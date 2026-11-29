/**
 * ============================================================
 * BACKEND API
 * ============================================================
 *
 * The one place the frontend talks to the Apps Script web app.
 *
 * - apiGet: read-only calls (getAllData). Only the action name
 *   and the TEST/PERSONAL mode go in the URL.
 * - apiPost: every create, update and delete. The data travels
 *   in the request body, so amounts, names and notes never show
 *   up in URLs, browser history or Google's request logs.
 *
 * The body is sent as text/plain JSON on purpose: it is a CORS
 * "simple request", so the browser does not send a preflight
 * OPTIONS call, which Apps Script cannot answer.
 *
 * ============================================================
 */

// Web app URL of the deployed Code.gs. Every browser that opens
// the app has to know it, so it is not a secret on its own; see
// README "Privacy" for what actually protects the data.
const BASE_URL =
"https://script.google.com/macros/s/AKfycbwZGBobKrROvavAglc9QZlBmbSggBudqJBH6dT7LrkPopdZDQVbCZ4FWhE926f1Z_Y-NQ/exec";

function apiGet(action, params = {}) {

    const query =
        new URLSearchParams({
            action,
            ...params
        });

    return fetch(
        `${BASE_URL}?${query.toString()}`
    );
}

function apiPost(action, params = {}) {

    // Values are sent as strings, exactly as the old query-string
    // calls did, so Code.gs sees the same input either way.
    const body = { action };

    Object.entries(params).forEach(
        ([key, value]) => {
            body[key] = String(value);
        }
    );

    return fetch(BASE_URL, {
        method: "POST",
        headers: {
            "Content-Type": "text/plain;charset=utf-8"
        },
        body: JSON.stringify(body)
    });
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
