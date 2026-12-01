/**
 * ============================================================
 * APP LOCK: FINGERPRINT, FACE OR PIN
 * ============================================================
 *
 * An optional lock, turned on in Profile & Settings. When it is
 * on, the app asks for a PIN, or the phone's fingerprint or face
 * check, when it opens and when you come back after the chosen
 * time away.
 *
 * What it is: a lock on this phone's copy of the app. It keeps
 * someone who picks up your phone from seeing your numbers. What
 * it is not: your account sign-in. Real sign-in comes with
 * logins (roadmap L1), and the lock is kept so it carries over:
 * the same PIN and the same fingerprint/face key can guard the
 * sign-in on this phone.
 *
 * How it works:
 * - The page is hidden before the first paint. A small script in
 *   index.html's <head> adds "app-locked" to <html> and
 *   appLock.css hides everything except #appLock, so no amount,
 *   saved offline copy included, shows before you unlock.
 * - The PIN (4 or 6 digits) is never stored. Only a salted
 *   PBKDF2-SHA256 hash of it is kept on this phone.
 * - Wrong PINs are counted on the phone. After 5 in a row you
 *   wait before trying again (1, then 5, 15 and 60 minutes).
 *   "Forgot PIN?" offers "Remove my data from this phone", which
 *   also turns the lock off so you can start again.
 * - Fingerprint or face uses the phone's own check (WebAuthn,
 *   the same technology as passkeys). The phone does the check;
 *   the app never sees a fingerprint or a face. The app keeps
 *   only the key's ID, and its public key for later logins.
 * - When you leave the app, it is covered at once so the app
 *   switcher shows the lock, not your balances (where the phone
 *   allows it). It locks if you were away for the chosen time,
 *   or left it open with no taps for 5 minutes (or the chosen
 *   time, if longer).
 *
 * Saved on this phone only (localStorage "wpAppLock"; the
 * session's last activity in sessionStorage "wpLockSession").
 * No Code.gs change.
 * ============================================================
 */

const WP_LOCK_KEY = "wpAppLock";
const WP_LOCK_SESSION_KEY = "wpLockSession";
const WP_LOCK_VERSION = 1;
const WP_PIN_ITERATIONS = 150000;
const WP_PIN_FREE_TRIES = 5;
// Wait after the 5th, 6th, 7th and every later wrong PIN.
const WP_PIN_WAITS_SECONDS = [60, 300, 900, 3600];
// A reload this soon after using the app doesn't ask again.
const WP_LOCK_RELOAD_GRACE_MS = 5000;
// Left open with no taps: lock after this long (or the chosen
// time, if longer).
const WP_LOCK_IDLE_MIN_SECONDS = 300;

const WP_LOCK_AFTER_CHOICES = [
    { seconds: 0, label: "Now", long: "as soon as you leave the app" },
    { seconds: 60, label: "1 min", long: "after 1 minute away" },
    { seconds: 300, label: "5 min", long: "after 5 minutes away" },
    { seconds: 900, label: "15 min", long: "after 15 minutes away" }
];

// ---------- Saved settings ----------

function getAppLock() {
    try {
        const lock = JSON.parse(localStorage.getItem(WP_LOCK_KEY) || "null");
        return lock && typeof lock === "object" ? lock : null;
    } catch (error) {
        return null;
    }
}

function saveAppLock(lock) {
    try {
        if (lock) localStorage.setItem(WP_LOCK_KEY, JSON.stringify(lock));
        else localStorage.removeItem(WP_LOCK_KEY);
    } catch (error) {
        // Storage blocked: the lock can't be kept on this phone.
    }
}

function isAppLockOn() {
    const lock = getAppLock();
    return !!(lock && lock.enabled && lock.pin && lock.pin.hash);
}

function getLockAfterSeconds(lock = getAppLock()) {
    const seconds = Number(lock && lock.after);
    return WP_LOCK_AFTER_CHOICES.some(choice => choice.seconds === seconds) ? seconds : 0;
}

function hasBiometricUnlock(lock = getAppLock()) {
    return !!(lock && lock.biometric && lock.biometric.id);
}

// ---------- This session (since the app was opened) ----------

function readLockSession() {
    try {
        return JSON.parse(sessionStorage.getItem(WP_LOCK_SESSION_KEY) || "null");
    } catch (error) {
        return null;
    }
}

function writeLockSession(at = Date.now()) {
    try {
        sessionStorage.setItem(WP_LOCK_SESSION_KEY, JSON.stringify({ at }));
    } catch (error) {
        // Ignore: the app just asks again next time.
    }
}

function clearLockSession() {
    try {
        sessionStorage.removeItem(WP_LOCK_SESSION_KEY);
    } catch (error) {
        // Ignore.
    }
}

// The same rule as the <head> script in index.html: lock on
// open, unless this is a reload moments after using the app.
function shouldLockOnOpen(lock, session, now = Date.now()) {
    if (!lock || !lock.enabled || !lock.pin || !lock.pin.hash) return false;
    if (!session || !Number.isFinite(Number(session.at))) return true;
    const away = now - Number(session.at);
    const grace = Math.max(getLockAfterSeconds(lock) * 1000, WP_LOCK_RELOAD_GRACE_MS);
    return !(away >= 0 && away < grace);
}

// Back after `awayMs` in the background: lock again?
function shouldLockAfterAway(lock, awayMs) {
    if (!lock || !lock.enabled) return false;
    return awayMs >= getLockAfterSeconds(lock) * 1000;
}

function getIdleLimitSeconds(lock = getAppLock()) {
    return Math.max(getLockAfterSeconds(lock), WP_LOCK_IDLE_MIN_SECONDS);
}

// ---------- PIN ----------

function bytesToBase64Url(bytes) {
    const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let text = "";
    view.forEach(byte => { text += String.fromCharCode(byte); });
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text) {
    const base = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
    const padded = base + "===".slice((base.length + 3) % 4);
    const raw = atob(padded);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
    return bytes;
}

function randomBytes(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return bytes;
}

async function hashPin(pin, saltText, iterations = WP_PIN_ITERATIONS) {
    const key = await crypto.subtle.importKey(
        "raw", new TextEncoder().encode(String(pin)), "PBKDF2", false, ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: base64UrlToBytes(saltText), iterations },
        key,
        256
    );
    return bytesToBase64Url(new Uint8Array(bits));
}

async function makePinRecord(pin) {
    const salt = bytesToBase64Url(randomBytes(16));
    return {
        salt,
        hash: await hashPin(pin, salt, WP_PIN_ITERATIONS),
        length: String(pin).length,
        iterations: WP_PIN_ITERATIONS
    };
}

// Compares without stopping at the first different letter.
function sameText(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

// Too easy to guess: one digit repeated, a straight run (1234,
// 654321) or two digits taking turns (1212).
function isWeakPin(pin) {
    const text = String(pin || "");
    if (!/^\d+$/.test(text)) return true;
    if (/^(\d)\1+$/.test(text)) return true;
    const digits = text.split("").map(Number);
    const steps = digits.slice(1).map((digit, i) => (digit - digits[i] + 10) % 10);
    if (steps.every(step => step === 1) || steps.every(step => step === 9)) return true;
    if (text.length >= 4 && /^(\d\d)\1+$/.test(text)) return true;
    return false;
}

// Seconds left before another PIN can be tried (0 = now).
function getPinWaitSeconds(lock = getAppLock(), now = Date.now()) {
    const until = Number(lock && lock.waitUntil) || 0;
    return until > now ? Math.ceil((until - now) / 1000) : 0;
}

function getPinTriesLeft(lock = getAppLock()) {
    const failed = Number(lock && lock.failed) || 0;
    return Math.max(WP_PIN_FREE_TRIES - failed, 0);
}

// Checks a PIN, counting wrong ones. Answers
// { ok } or { ok: false, wait, triesLeft }.
async function checkPin(pin, now = Date.now()) {
    const lock = getAppLock();
    if (!lock || !lock.pin) return { ok: false, wait: 0, triesLeft: 0 };
    const wait = getPinWaitSeconds(lock, now);
    if (wait) return { ok: false, wait, triesLeft: 0 };

    const hash = await hashPin(pin, lock.pin.salt, lock.pin.iterations || WP_PIN_ITERATIONS);
    const fresh = getAppLock() || lock;
    if (sameText(hash, lock.pin.hash)) {
        fresh.failed = 0;
        fresh.waitUntil = 0;
        saveAppLock(fresh);
        return { ok: true };
    }
    fresh.failed = (Number(fresh.failed) || 0) + 1;
    if (fresh.failed >= WP_PIN_FREE_TRIES) {
        const index = Math.min(fresh.failed - WP_PIN_FREE_TRIES, WP_PIN_WAITS_SECONDS.length - 1);
        fresh.waitUntil = now + WP_PIN_WAITS_SECONDS[index] * 1000;
    }
    saveAppLock(fresh);
    return { ok: false, wait: getPinWaitSeconds(fresh, now), triesLeft: getPinTriesLeft(fresh) };
}

function formatWait(seconds) {
    if (seconds >= 3600) return "1 hour";
    if (seconds > 60) return `${Math.ceil(seconds / 60)} minutes`;
    if (seconds === 60) return "1 minute";
    return `${seconds} seconds`;
}

// ---------- Fingerprint or face (WebAuthn, on this phone) ----------

async function canUseBiometricUnlock() {
    try {
        if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) return false;
        if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== "function") return false;
        return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    } catch (error) {
        return false;
    }
}

// Asks the phone to make a fingerprint/face key for this app.
async function registerBiometricUnlock() {
    const lock = getAppLock();
    if (!lock) return false;
    const userId = (lock.biometric && lock.biometric.user) || lock.deviceId || bytesToBase64Url(randomBytes(16));
    const credential = await navigator.credentials.create({
        publicKey: {
            challenge: randomBytes(32),
            rp: { name: "Wealth Planner" },
            user: {
                id: base64UrlToBytes(userId),
                name: "Wealth Planner app lock",
                displayName: "Wealth Planner app lock"
            },
            pubKeyCredParams: [
                { type: "public-key", alg: -7 },
                { type: "public-key", alg: -257 }
            ],
            authenticatorSelection: {
                authenticatorAttachment: "platform",
                userVerification: "required",
                residentKey: "discouraged",
                requireResidentKey: false
            },
            timeout: 60000,
            attestation: "none"
        }
    });
    if (!credential) return false;
    const response = credential.response || {};
    let publicKey = "";
    let alg = null;
    try {
        if (typeof response.getPublicKey === "function") {
            const key = response.getPublicKey();
            if (key) publicKey = bytesToBase64Url(new Uint8Array(key));
        }
        if (typeof response.getPublicKeyAlgorithm === "function") alg = response.getPublicKeyAlgorithm();
    } catch (error) {
        // Older browsers: the key ID is enough to unlock.
    }
    const fresh = getAppLock() || lock;
    fresh.biometric = {
        id: bytesToBase64Url(new Uint8Array(credential.rawId)),
        user: userId,
        // Kept for logins (L1): the account can trust this key.
        publicKey,
        alg,
        addedAt: new Date().toISOString()
    };
    saveAppLock(fresh);
    return true;
}

// Is the "user verified" flag set in the phone's answer?
function authenticatorVerifiedUser(authenticatorData) {
    const bytes = new Uint8Array(authenticatorData || []);
    return bytes.length > 32 && (bytes[32] & 0x04) === 0x04;
}

// Asks the phone for a fingerprint or face check. true when
// the phone confirmed it was you.
async function checkBiometric() {
    const lock = getAppLock();
    if (!hasBiometricUnlock(lock) || !navigator.credentials) return false;
    const challenge = randomBytes(32);
    const assertion = await navigator.credentials.get({
        publicKey: {
            challenge,
            allowCredentials: [{ type: "public-key", id: base64UrlToBytes(lock.biometric.id), transports: ["internal"] }],
            userVerification: "required",
            timeout: 60000
        }
    });
    if (!assertion || !assertion.response) return false;
    let clientData = {};
    try {
        clientData = JSON.parse(new TextDecoder().decode(assertion.response.clientDataJSON));
    } catch (error) {
        return false;
    }
    return clientData.type === "webauthn.get" &&
        clientData.challenge === bytesToBase64Url(challenge) &&
        authenticatorVerifiedUser(assertion.response.authenticatorData);
}

// ---------- The lock screen ----------

// mode: "lock" (opening the app), "verify" (before changing the
// lock), "setup" (choosing a PIN), "bio" (offer fingerprint/face),
// "reset" (forgot PIN).
let appLockUi = null;
let appLockLastActive = Date.now();
let appLockHiddenAt = 0;
let appLockIdleTimer = null;
let appLockWaitTimer = null;
let appLockBiometricBusy = false;
let appLockBiometricAvailable = false;

function isAppLocked() {
    return typeof document !== "undefined" && !!document.documentElement &&
        document.documentElement.classList.contains("app-locked");
}

// A setup or verify screen is open (Back closes it, backNav.js).
function isAppLockDialogOpen() {
    return !!appLockUi && appLockUi.mode !== "lock" && appLockUi.mode !== "reset";
}

function appLockElement() {
    return document.getElementById("appLock");
}

function lockApp() {
    if (!isAppLockOn()) return;
    const root = document.documentElement;
    root.classList.add("app-locked");
    root.classList.remove("app-covered");
    clearLockSession();
    if (appLockUi && appLockUi.mode !== "lock" && appLockUi.resolve) appLockUi.resolve(false);
    appLockUi = { mode: "lock", entry: "", message: "" };
    renderAppLock();
    autoBiometric();
}

function unlockApp() {
    const root = document.documentElement;
    root.classList.remove("app-locked", "app-covered");
    appLockUi = null;
    appLockLastActive = Date.now();
    writeLockSession(appLockLastActive);
    renderAppLock();
}

function closeAppLockDialog(result) {
    const ui = appLockUi;
    appLockUi = null;
    renderAppLock();
    if (ui && ui.resolve) ui.resolve(result);
}

function lockTitleFor(ui, lock) {
    switch (ui.mode) {
        case "setup":
            return ui.firstPin ? "Enter it again" : `Choose a ${ui.length}-digit PIN`;
        case "verify":
            return ui.title || "Enter your PIN";
        case "bio":
            return "Unlock with fingerprint or face?";
        case "reset":
            return "Forgot your PIN?";
        default:
            return "Enter your PIN";
    }
}

function lockSubFor(ui, lock) {
    switch (ui.mode) {
        case "setup":
            return ui.firstPin
                ? "To make sure it's right."
                : "You'll use it to open Wealth Planner on this phone.";
        case "verify":
            return ui.text || "To change the app lock.";
        case "bio":
            return "Your phone does the check. Wealth Planner never sees or keeps your fingerprint or face. Your PIN still works too.";
        case "reset":
            return "For your safety the PIN can't be shown or sent. You can remove your data from this phone and start again. Your sheet stays as it is, and the numbers come back once you enter your access key.";
        default:
            return hasBiometricUnlock(lock) ? "Or use your fingerprint or face." : "Wealth Planner is locked.";
    }
}

function renderLockDots(length, filled, state = "") {
    let dots = "";
    for (let i = 0; i < length; i += 1) dots += `<span class="app-lock-dot ${i < filled ? "on" : ""}"></span>`;
    return `<div class="app-lock-dots ${state}" aria-hidden="true">${dots}</div>`;
}

function renderLockKeypad(showBio) {
    const key = digit => `<button type="button" class="app-lock-key" onclick="appLockPress('${digit}')" aria-label="${digit}">${digit}</button>`;
    const bio = showBio
        ? `<button type="button" class="app-lock-key app-lock-key-icon" onclick="appLockUseBiometric()" aria-label="Use fingerprint or face">${icon("fingerprint")}</button>`
        : `<span class="app-lock-key-gap"></span>`;
    return `<div class="app-lock-keypad">
        ${["1", "2", "3", "4", "5", "6", "7", "8", "9"].map(key).join("")}
        ${bio}
        ${key("0")}
        <button type="button" class="app-lock-key app-lock-key-icon" onclick="appLockPress('back')" aria-label="Delete">${icon("delete")}</button>
    </div>`;
}

function renderAppLock() {
    const el = appLockElement();
    if (!el) return;
    const ui = appLockUi;
    const open = !!ui;
    el.classList.toggle("show", open);
    if (open) el.removeAttribute("hidden");
    else el.setAttribute("hidden", "");
    document.documentElement.classList.toggle("app-lock-open", open);
    const body = document.getElementById("appLockBody");
    if (!body) return;
    if (!open) {
        body.innerHTML = renderAppLockCover();
        return;
    }

    const lock = getAppLock();
    const wait = (ui.mode === "lock" || ui.mode === "verify") ? getPinWaitSeconds(lock) : 0;
    const length = ui.mode === "setup" ? ui.length : ((lock && lock.pin && lock.pin.length) || 6);
    const showBio = (ui.mode === "lock" || ui.mode === "verify") && hasBiometricUnlock(lock);
    const headIcon = ui.mode === "bio" ? "fingerprint" : ui.mode === "reset" ? "shield-alert" : ui.mode === "setup" ? "shield-check" : "lock";

    let main = "";
    if (ui.mode === "bio") {
        main = `<div class="app-lock-actions">
            <button type="button" class="app-lock-primary" onclick="appLockAddBiometric()">${icon("fingerprint")} Use fingerprint or face</button>
            <button type="button" class="app-lock-link" onclick="appLockFinishSetup()">Not now</button>
        </div>`;
    } else if (ui.mode === "reset") {
        main = `<div class="app-lock-actions">
            <button type="button" class="app-lock-danger" onclick="appLockResetDevice()">${icon("trash-2")} Remove my data from this phone</button>
            <button type="button" class="app-lock-link" onclick="appLockBackToPin()">Back to PIN</button>
        </div>`;
    } else {
        const message = wait
            ? `Too many wrong tries. Try again in ${formatWait(wait)}.`
            : ui.message || "";
        main = `${renderLockDots(length, ui.entry.length, ui.shake ? "shake" : "")}
            <p class="app-lock-msg ${ui.messageType || (wait ? "error" : "")}" role="alert">${escapeHtml(message)}</p>
            ${renderLockKeypad(showBio)}
            <div class="app-lock-foot">
                ${ui.mode === "setup" && !ui.firstPin
                    ? `<button type="button" class="app-lock-link" onclick="appLockSwitchLength()">Use a ${ui.length === 6 ? 4 : 6}-digit PIN instead</button>`
                    : ""}
                ${ui.mode === "lock" ? `<button type="button" class="app-lock-link" onclick="appLockForgot()">Forgot PIN?</button>` : ""}
                ${ui.mode === "setup" || ui.mode === "verify"
                    ? `<button type="button" class="app-lock-link" onclick="appLockCancel()">Cancel</button>`
                    : ""}
            </div>`;
    }

    body.innerHTML = `
        <div class="app-lock-brand">${renderAppLockMark()}<span>Wealth Planner</span></div>
        <div class="app-lock-center">
            <div class="app-lock-icon">${icon(headIcon)}</div>
            <h2 id="appLockTitle" class="app-lock-title">${escapeHtml(lockTitleFor(ui, lock))}</h2>
            <p class="app-lock-sub">${escapeHtml(lockSubFor(ui, lock))}</p>
            ${main}
        </div>
        <p class="app-lock-note">${icon("shield")} Locks this phone's copy of the app. Your account sign-in comes with logins.</p>
    `;
    if (ui.shake) {
        ui.shake = false;
    }
    if (wait && typeof setTimeout === "function") {
        clearTimeout(appLockWaitTimer);
        appLockWaitTimer = setTimeout(() => { if (appLockUi) renderAppLock(); }, 1000);
    }
}

function renderAppLockMark() {
    return `<svg class="app-lock-mark" viewBox="0 0 512 512" aria-hidden="true"><path d="M128 168 L196 340 L256 206 L316 340 L384 168" fill="none" stroke="currentColor" stroke-width="30"/><path d="M220 414 H292" stroke="var(--wp-opportunity)" stroke-width="10" stroke-linecap="round"/></svg>`;
}

// What shows while the app is covered in the app switcher.
function renderAppLockCover() {
    return `<div class="app-lock-brand">${renderAppLockMark()}<span>Wealth Planner</span></div>
        <div class="app-lock-center"><div class="app-lock-icon">${icon("lock")}</div></div>`;
}

// ---------- Keypad ----------

async function appLockPress(key) {
    const ui = appLockUi;
    if (!ui || ui.checking || !(ui.mode === "lock" || ui.mode === "verify" || ui.mode === "setup")) return;
    const lock = getAppLock();
    if (ui.mode !== "setup" && getPinWaitSeconds(lock)) return;
    const length = ui.mode === "setup" ? ui.length : ((lock && lock.pin && lock.pin.length) || 6);

    if (key === "back") {
        ui.entry = ui.entry.slice(0, -1);
        renderAppLock();
        return;
    }
    if (!/^\d$/.test(key) || ui.entry.length >= length) return;
    ui.entry += key;
    if (ui.entry.length === 1) ui.message = "";
    renderAppLock();
    if (ui.entry.length < length) return;

    const entry = ui.entry;
    if (ui.mode === "setup") {
        await appLockSetupStep(entry);
        return;
    }

    ui.checking = true;
    const result = await checkPin(entry);
    ui.checking = false;
    if (appLockUi !== ui) return;
    if (result.ok) {
        if (ui.mode === "lock") unlockApp();
        else closeAppLockDialog(true);
        return;
    }
    ui.entry = "";
    ui.shake = true;
    ui.messageType = "error";
    ui.message = result.wait
        ? `Too many wrong tries. Try again in ${formatWait(result.wait)}.`
        : `Wrong PIN. ${result.triesLeft} ${result.triesLeft === 1 ? "try" : "tries"} left before a short wait.`;
    renderAppLock();
}

async function appLockSetupStep(entry) {
    const ui = appLockUi;
    if (!ui.firstPin) {
        if (isWeakPin(entry)) {
            ui.entry = "";
            ui.shake = true;
            ui.messageType = "error";
            ui.message = "Too easy to guess. Try one without a pattern.";
            renderAppLock();
            return;
        }
        ui.firstPin = entry;
        ui.entry = "";
        ui.message = "";
        renderAppLock();
        return;
    }
    if (entry !== ui.firstPin) {
        ui.firstPin = "";
        ui.entry = "";
        ui.shake = true;
        ui.messageType = "error";
        ui.message = "Those didn't match. Choose your PIN again.";
        renderAppLock();
        return;
    }
    ui.checking = true;
    const pin = await makePinRecord(entry);
    ui.checking = false;
    const existing = getAppLock();
    const lock = Object.assign({}, existing || {}, {
        v: WP_LOCK_VERSION,
        enabled: true,
        pin,
        failed: 0,
        waitUntil: 0,
        after: existing ? getLockAfterSeconds(existing) : 0,
        // A stable ID for this phone, so logins (L1) can list it.
        deviceId: (existing && existing.deviceId) || bytesToBase64Url(randomBytes(16)),
        createdAt: (existing && existing.createdAt) || new Date().toISOString()
    });
    saveAppLock(lock);
    writeLockSession();
    if (ui.changing || hasBiometricUnlock(lock) || !appLockBiometricAvailable) {
        appLockFinishSetup();
        return;
    }
    appLockUi = { mode: "bio", resolve: ui.resolve, entry: "" };
    renderAppLock();
}

function appLockSwitchLength() {
    if (!appLockUi || appLockUi.mode !== "setup") return;
    appLockUi.length = appLockUi.length === 6 ? 4 : 6;
    appLockUi.entry = "";
    appLockUi.message = "";
    renderAppLock();
}

function appLockCancel() {
    if (!appLockUi) return;
    closeAppLockDialog(false);
}

function appLockForgot() {
    if (!appLockUi) return;
    appLockUi = { mode: "reset", entry: "" };
    renderAppLock();
}

function appLockBackToPin() {
    appLockUi = { mode: "lock", entry: "", message: "" };
    renderAppLock();
}

// Back button (backNav.js) on a setup or verify screen.
function appLockBack() {
    const ui = appLockUi;
    if (!ui) return;
    if (ui.mode === "setup" && ui.firstPin) {
        ui.firstPin = "";
        ui.entry = "";
        ui.message = "";
        renderAppLock();
        return;
    }
    if (ui.mode === "bio") {
        appLockFinishSetup();
        return;
    }
    closeAppLockDialog(false);
}

async function appLockUseBiometric() {
    if (appLockBiometricBusy || !appLockUi) return;
    const ui = appLockUi;
    appLockBiometricBusy = true;
    let ok = false;
    try {
        ok = await checkBiometric();
    } catch (error) {
        ok = false;
    }
    appLockBiometricBusy = false;
    if (appLockUi !== ui) return;
    if (ok) {
        const lock = getAppLock();
        if (lock) {
            lock.failed = 0;
            lock.waitUntil = 0;
            saveAppLock(lock);
        }
        if (ui.mode === "lock") unlockApp();
        else closeAppLockDialog(true);
        return;
    }
    ui.messageType = "";
    ui.message = "Fingerprint or face wasn't confirmed. Use your PIN, or tap the fingerprint to try again.";
    renderAppLock();
}

// Opening the app: ask the phone straight away. Some phones
// only allow it after a tap; then the fingerprint key waits.
function autoBiometric() {
    if (!hasBiometricUnlock() || typeof document === "undefined" || document.visibilityState === "hidden") return;
    if (appLockUi && appLockUi.mode === "lock" && !appLockUi.autoTried && !getPinWaitSeconds()) {
        appLockUi.autoTried = true;
        appLockUseBiometric().then(() => {
            if (appLockUi && appLockUi.mode === "lock") {
                appLockUi.message = "";
                renderAppLock();
            }
        });
    }
}

async function appLockAddBiometric() {
    const ui = appLockUi;
    if (appLockBiometricBusy) return;
    appLockBiometricBusy = true;
    let ok = false;
    try {
        ok = await registerBiometricUnlock();
    } catch (error) {
        ok = false;
    }
    appLockBiometricBusy = false;
    if (appLockUi !== ui) return;
    if (!ok) {
        ui.message = "";
        appLockFinishSetup("App lock is on with your PIN. Fingerprint or face wasn't added; you can try again in Settings.");
        return;
    }
    appLockFinishSetup("App lock is on. Use your fingerprint, face or PIN.");
}

function appLockFinishSetup(message) {
    const changing = appLockUi && appLockUi.changing;
    closeAppLockDialog(true);
    if (typeof showStatus === "function") {
        showStatus(message || (changing ? "PIN changed." : "App lock is on."), "success");
    }
    if (typeof renderSettings === "function" && document.getElementById("settingsSheet")?.classList.contains("show")) {
        renderSettings();
    }
}

// Forgot PIN: remove everything kept on this phone, the lock
// included, and start again. The Sheet is not touched.
function appLockResetDevice() {
    if (typeof clearDeviceData === "function") clearDeviceData();
    saveAppLock(null);
    clearLockSession();
    document.documentElement.classList.remove("app-locked", "app-covered");
    if (typeof location !== "undefined" && typeof location.reload === "function") location.reload();
}

// ---------- Settings actions ----------

function openAppLockDialog(ui) {
    return new Promise(resolve => {
        appLockUi = Object.assign({ entry: "", message: "", resolve }, ui);
        renderAppLock();
    });
}

// Turn on: choose a PIN, then offer fingerprint or face.
async function startAppLockSetup() {
    appLockBiometricAvailable = await canUseBiometricUnlock();
    if (typeof closeSettings === "function") closeSettings();
    await openAppLockDialog({ mode: "setup", length: 6, firstPin: "" });
}

// Ask for the PIN (or fingerprint/face) before a change.
function verifyAppLock(title, text) {
    if (!isAppLockOn()) return Promise.resolve(true);
    return openAppLockDialog({ mode: "verify", title, text });
}

async function turnOffAppLock() {
    const ok = await verifyAppLock("Turn off app lock?", "Enter your PIN to turn it off.");
    if (!ok) return;
    saveAppLock(null);
    if (typeof showStatus === "function") showStatus("App lock is off.", "success");
    if (typeof renderSettings === "function") renderSettings();
}

async function changeAppLockPin() {
    const ok = await verifyAppLock("Enter your current PIN", "Then choose a new one.");
    if (!ok) return;
    const lock = getAppLock();
    await openAppLockDialog({ mode: "setup", length: (lock && lock.pin && lock.pin.length) || 6, firstPin: "", changing: true });
}

async function toggleBiometricUnlock() {
    const lock = getAppLock();
    if (!lock) return;
    if (hasBiometricUnlock(lock)) {
        lock.biometric = null;
        saveAppLock(lock);
        if (typeof showStatus === "function") showStatus("Fingerprint or face unlock is off. Your PIN still works.", "success");
        renderSettings();
        return;
    }
    const ok = await verifyAppLock("Enter your PIN", "Then confirm with your fingerprint or face.");
    if (!ok) return;
    let added = false;
    appLockBiometricBusy = true;
    try {
        added = await registerBiometricUnlock();
    } catch (error) {
        added = false;
    }
    appLockBiometricBusy = false;
    if (typeof showStatus === "function") {
        showStatus(added ? "Fingerprint or face unlock is on." : "Fingerprint or face wasn't added. Try again.", added ? "success" : "error");
    }
    renderSettings();
}

function setLockAfter(seconds) {
    const lock = getAppLock();
    if (!lock) return;
    lock.after = WP_LOCK_AFTER_CHOICES.some(choice => choice.seconds === seconds) ? seconds : 0;
    saveAppLock(lock);
    if (typeof renderSettings === "function") renderSettings();
}

// The Security group in Profile & Settings.
function renderAppLockSettings() {
    const lock = getAppLock();
    const on = isAppLockOn();
    if (!on) {
        return `${renderSettingsRow({
            iconName: "lock",
            title: "App lock",
            text: "Ask for your fingerprint, face or a PIN when the app opens",
            action: "startAppLockSetup()",
            trailing: "switch",
            checked: false
        })}
        ${renderAppLockNotice()}`;
    }
    const after = getLockAfterSeconds(lock);
    const choice = WP_LOCK_AFTER_CHOICES.find(item => item.seconds === after) || WP_LOCK_AFTER_CHOICES[0];
    const bioRow = hasBiometricUnlock(lock) || appLockBiometricAvailable
        ? renderSettingsRow({
            iconName: "fingerprint",
            title: "Fingerprint or face",
            text: hasBiometricUnlock(lock) ? "On · your phone does the check" : "Unlock without typing your PIN",
            action: "toggleBiometricUnlock()",
            trailing: "switch",
            checked: hasBiometricUnlock(lock)
        })
        : "";
    return `${renderSettingsRow({
            iconName: "lock",
            title: "App lock",
            text: `On · ${lock.pin.length}-digit PIN${hasBiometricUnlock(lock) ? ", fingerprint or face" : ""}`,
            action: "turnOffAppLock()",
            trailing: "switch",
            checked: true
        })}
        ${bioRow}
        <div class="settings-row static app-lock-after-row">
            <span class="settings-icon">${icon("clock")}</span>
            <span class="settings-text">
                <span class="settings-title">Lock again</span>
                <span class="settings-desc">${escapeHtml(`Locks ${choice.long}, or after ${getIdleLimitSeconds(lock) / 60} minutes with no taps`)}</span>
            </span>
            <div class="segmented segmented-fill" role="radiogroup" aria-label="Lock again">
                ${WP_LOCK_AFTER_CHOICES.map(item => `<button type="button" role="radio"
                    aria-checked="${item.seconds === after ? "true" : "false"}"
                    class="${item.seconds === after ? "on" : ""}"
                    onclick="setLockAfter(${item.seconds})">${item.label}</button>`).join("")}
            </div>
        </div>
        ${renderSettingsRow({
            iconName: "key-round",
            title: "Change PIN",
            text: "Enter your current PIN, then a new one",
            action: "changeAppLockPin()"
        })}
        ${renderAppLockNotice()}`;
}

function renderAppLockNotice() {
    return `<div class="settings-row static settings-notice">
        <span class="settings-icon">${icon("info")}</span>
        <span class="settings-text">
            <span class="settings-title">A lock for this phone</span>
            <span class="settings-desc">It keeps anyone holding your phone out of the app and the copy saved here. It isn't your account sign-in yet: that comes with logins, and your lock carries over.</span>
        </span>
    </div>`;
}

// ---------- Watching for time away ----------

function noteAppLockActivity() {
    if (isAppLocked()) return;
    appLockLastActive = Date.now();
}

function onAppLockHidden() {
    // The phone's own fingerprint/face prompt can hide the page
    // for a moment: that isn't leaving the app.
    if (!isAppLockOn() || appLockBiometricBusy) return;
    if (isAppLocked()) {
        // Really left: ask for fingerprint/face again on return.
        if (appLockUi) appLockUi.autoTried = false;
        return;
    }
    appLockHiddenAt = Date.now();
    writeLockSession(appLockLastActive);
    if (getLockAfterSeconds() === 0) {
        lockApp();
        return;
    }
    // Covered at once, so the app switcher doesn't show amounts.
    document.documentElement.classList.add("app-covered");
    renderAppLock();
}

function onAppLockVisible() {
    const root = document.documentElement;
    if (appLockBiometricBusy) return;
    if (!isAppLockOn()) {
        root.classList.remove("app-covered");
        return;
    }
    if (isAppLocked()) {
        autoBiometric();
        return;
    }
    const away = appLockHiddenAt ? Date.now() - appLockHiddenAt : 0;
    appLockHiddenAt = 0;
    if (shouldLockAfterAway(getAppLock(), away)) {
        lockApp();
        return;
    }
    root.classList.remove("app-covered");
    appLockLastActive = Date.now();
    writeLockSession(appLockLastActive);
}

function checkAppLockIdle() {
    if (!isAppLockOn() || isAppLocked() || isAppLockDialogOpen()) return;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    const idle = Date.now() - appLockLastActive;
    if (idle >= getIdleLimitSeconds() * 1000) {
        lockApp();
        return;
    }
    writeLockSession(appLockLastActive);
}

function onAppLockKey(event) {
    if (!appLockUi) return;
    if (/^\d$/.test(event.key)) {
        event.preventDefault();
        appLockPress(event.key);
    } else if (event.key === "Backspace") {
        event.preventDefault();
        appLockPress("back");
    } else if (event.key === "Escape" && isAppLockDialogOpen()) {
        event.preventDefault();
        appLockBack();
    }
}

function initAppLock() {
    if (typeof document === "undefined" || !document.documentElement || typeof window === "undefined") return;
    const root = document.documentElement;
    const lock = getAppLock();
    // The <head> script locked already; check again here in case
    // it couldn't run.
    if (shouldLockOnOpen(lock, readLockSession())) root.classList.add("app-locked");
    if (!isAppLockOn()) root.classList.remove("app-locked", "app-covered");

    if (isAppLocked()) {
        appLockUi = { mode: "lock", entry: "", message: "" };
        renderAppLock();
        autoBiometric();
    } else {
        renderAppLock();
        if (isAppLockOn()) writeLockSession();
    }
    canUseBiometricUnlock().then(available => { appLockBiometricAvailable = available; });

    ["pointerdown", "keydown", "touchstart", "scroll"].forEach(type =>
        window.addEventListener(type, noteAppLockActivity, { passive: true, capture: true }));
    document.addEventListener("keydown", onAppLockKey, true);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") onAppLockHidden();
        else onAppLockVisible();
    });
    window.addEventListener("pagehide", onAppLockHidden);
    window.addEventListener("pageshow", event => { if (event.persisted) onAppLockVisible(); });
    if (typeof setInterval === "function") appLockIdleTimer = setInterval(checkAppLockIdle, 15000);
}

try {
    initAppLock();
} catch (error) {
    console.error("App lock", error);
}
