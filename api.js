/**
 * ============================================================
 * BACKEND API
 * ============================================================
 *
 * The one place the frontend talks to the Apps Script web app.
 *
 * Every call, reads included, is a POST with the data in the
 * request body. Amounts, names, notes and the access key never
 * show up in URLs, browser history or Google's request logs.
 *
 * The body is sent as text/plain JSON on purpose: it is a CORS
 * "simple request", so the browser does not send a preflight
 * OPTIONS call, which Apps Script cannot answer.
 *
 * Access key: when the Script Property ACCESS_KEY is set in
 * Apps Script, Code.gs only answers requests that carry it. The
 * first time a browser is refused, it asks for the key once and
 * keeps it in this browser's localStorage.
 *
 * ============================================================
 */

// Web app URL of the deployed Code.gs. Every browser that opens
// the app has to know it, so it is not a secret; the access key
// is what keeps the data private.
const BASE_URL =
"https://script.google.com/macros/s/AKfycbwZGBobKrROvavAglc9QZlBmbSggBudqJBH6dT7LrkPopdZDQVbCZ4FWhE926f1Z_Y-NQ/exec";

const ACCESS_KEY_STORAGE = "wealthPlannerAccessKey";

function getStoredAccessKey() {
    try {
        return localStorage.getItem(ACCESS_KEY_STORAGE) || "";
    } catch (error) {
        return "";
    }
}

function storeAccessKey(key) {
    try {
        if (key) {
            localStorage.setItem(ACCESS_KEY_STORAGE, key);
        } else {
            localStorage.removeItem(ACCESS_KEY_STORAGE);
        }
    } catch (error) {
        // Private window or blocked storage: the key is asked
        // again next time.
    }
}

// The copy of the Sheet kept for an instant start (app.js). Gone
// with the key, so a refused browser doesn't keep showing it.
function clearSavedAppData() {
    try {
        Object.keys(localStorage)
            .filter(name => name.indexOf("wpDataCache:") === 0)
            .forEach(name => localStorage.removeItem(name));
    } catch (error) {
        // Storage blocked: nothing was saved either.
    }
    if (typeof forgetServerData === "function") forgetServerData();
}

function isAccessDenied(text) {
    try {
        return JSON.parse(text).accessDenied === true;
    } catch (error) {
        return false;
    }
}

// Only one key prompt at a time, even if several calls are
// refused together (for example during page load).
let accessKeyPrompt = null;

function askForAccessKey() {

    if (!accessKeyPrompt) {
        accessKeyPrompt =
            Promise.resolve().then(() => {
                const entered =
                    window.prompt(
                        "Enter your Wealth Planner access key"
                    );
                const key = (entered || "").trim();
                storeAccessKey(key);
                return key;
            })
            .finally(() => {
                accessKeyPrompt = null;
            });
    }

    return accessKeyPrompt;
}

async function sendApiRequest(body, key) {

    const response =
        await fetch(BASE_URL, {
            method: "POST",
            headers: {
                "Content-Type": "text/plain;charset=utf-8"
            },
            body: JSON.stringify({
                ...body,
                key
            })
        });

    return response.text();
}

// Returns a Response, like fetch, so callers keep using
// response.json().
async function apiPost(action, params = {}) {

    // Values are sent as strings, exactly as the old query-string
    // calls did, so Code.gs sees the same input either way.
    const body = { action };

    Object.entries(params).forEach(
        ([key, value]) => {
            body[key] = String(value);
        }
    );

    let key = getStoredAccessKey();
    let text = await sendApiRequest(body, key);

    if (isAccessDenied(text)) {

        const previousKey = key;

        // Another call may have just been given the key.
        key = getStoredAccessKey();

        if (!key || key === previousKey) {
            key = await askForAccessKey();
        }

        if (key) {
            text = await sendApiRequest(body, key);
        }

        if (isAccessDenied(text)) {
            storeAccessKey("");
            clearSavedAppData();
            if (typeof showStatus === "function") {
                showStatus(
                    "Access key missing or wrong. Reload the page to try again.",
                    "error"
                );
            }
        }
    }

    return new Response(text, {
        headers: {
            "Content-Type": "application/json"
        }
    });
}

// Reads go through the same POST path, so the access key never
// has to travel in a URL.
function apiGet(action, params = {}) {
    return apiPost(action, params);
}

// Same as apiPost, for callers that already built a
// URLSearchParams object that includes "action".
function apiPostSearchParams(searchParams) {

    const params =
        Object.fromEntries(searchParams);

    const action = params.action;
    delete params.action;

    return apiPost(action, params);
}
