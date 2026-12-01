/**
 * Wealth Planner service worker.
 *
 * 1. Sharing to the app. Android sends a shared screenshot, PDF
 *    or CSV statement (Share → Wealth Planner) to ./share-receipt
 *    as a form post. GitHub Pages can't take a post, so this
 *    worker catches it, keeps the file on this phone for a moment
 *    (in the "wp-share-inbox" cache) and opens the app at
 *    ./?shared=receipt (a picture: Scan Receipt) or
 *    ./?shared=statement (a PDF or CSV: Import a statement), where
 *    shareReceipt.js picks it up. Nothing leaves the phone, and a
 *    PDF's password is only ever typed in the app.
 *
 * 2. Opening without a connection. The app's own files (the page,
 *    scripts, styles, icons) are kept in the "wp-app" cache. They
 *    are always fetched fresh first, so an update on GitHub Pages
 *    shows up straight away; the kept copy is used only when the
 *    phone is offline or the network takes too long. The PDF
 *    reader (vendor/pdfjs/), which the page only loads when a
 *    statement is opened, is kept as well. No money
 *    data is ever stored here: the Sheet's numbers live in the
 *    app's own saved copy (app.js), which "Remove my data from
 *    this phone" clears. Calls to Apps Script are never touched.
 */

const APP_CACHE = "wp-app-v1";
// After this long, a slow network loses to the kept copy.
const NETWORK_WAIT_MS = 3500;

const SHARE_CACHE = "wp-share-inbox";
const SHARE_FILE_KEY = "./share-inbox/file";
const SHARE_TEXT_KEY = "./share-inbox/text";

// Files the page loads only when needed, so they aren't in
// index.html: the PDF reader for Import a statement (must match
// statementImport.js).
const EXTRA_APP_FILES = [
    "./vendor/pdfjs/pdf.min.js",
    "./vendor/pdfjs/pdf.worker.min.js"
];

// The page and every file it loads, read from index.html itself so
// this list never goes out of date.
async function keepAppFiles() {
    const cache = await caches.open(APP_CACHE);
    const page = await fetch("./", { cache: "no-cache" });
    if (!page.ok) return;
    const html = await page.clone().text();
    await cache.put("./", page);
    const files = new Set(["./manifest.webmanifest", ...EXTRA_APP_FILES]);
    html.replace(/(?:src|href)="([^"]+)"/g, (match, url) => {
        if (!/^(https?:|data:|#|mailto:)/.test(url)) files.add(url);
        return match;
    });
    await Promise.all([...files].map(url =>
        fetch(url, { cache: "no-cache" })
            .then(response => (response.ok ? cache.put(url, response) : null))
            .catch(() => null)
    ));
}

self.addEventListener("install", event => {
    self.skipWaiting();
    event.waitUntil(keepAppFiles().catch(() => null));
});
self.addEventListener("activate", event => event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
        .filter(name => name.indexOf("wp-app-") === 0 && name !== APP_CACHE)
        .map(name => caches.delete(name)));
    await self.clients.claim();
})()));

function isAppFile(request) {
    if (request.method !== "GET") return false;
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    if (!url.pathname.startsWith(new URL(self.registration.scope).pathname)) return false;
    return !url.pathname.includes("/share-inbox/");
}

// Fresh from the network first; the kept copy when offline or slow.
async function appFile(event) {
    const request = event.request;
    const cache = await caches.open(APP_CACHE);
    const isPage = request.mode === "navigate";
    const key = isPage ? "./" : request;
    const fromNetwork = fetch(request).then(response => {
        if (response && response.ok && response.type === "basic") {
            event.waitUntil(cache.put(key, response.clone()));
        }
        return response;
    });
    const kept = () => cache.match(key, { ignoreSearch: true });
    try {
        return await Promise.race([
            fromNetwork,
            new Promise((resolve, reject) => setTimeout(async () => {
                const copy = await kept();
                if (copy) resolve(copy);
                else fromNetwork.then(resolve, reject);
            }, NETWORK_WAIT_MS))
        ]);
    } catch (error) {
        const copy = await kept();
        if (copy) return copy;
        throw error;
    }
}

function isShareRequest(url) {
    return new URL(url).pathname.endsWith("/share-receipt");
}

// A PDF or CSV is a statement; anything else (a picture) is a
// receipt. Some apps send no type, so the name counts too.
function isStatementFile(file) {
    const type = String(file.type || "").toLowerCase();
    const name = String(file.name || "").toLowerCase();
    if (type.indexOf("image/") === 0) return false;
    return /^(application\/pdf|text\/csv|text\/comma-separated-values|application\/csv|application\/vnd\.ms-excel)$/.test(type) ||
        /\.(pdf|csv)$/.test(name);
}

async function receiveShare(request) {
    const appUrl = new URL("./", self.registration.scope);
    try {
        const form = await request.formData();
        const file = form.getAll("receipt").find(item => item && typeof item === "object" && item.size > 0);
        const text = [form.get("title"), form.get("text"), form.get("url")]
            .filter(value => typeof value === "string" && value.trim())
            .join("\n");
        const cache = await caches.open(SHARE_CACHE);
        await cache.delete(SHARE_FILE_KEY);
        await cache.delete(SHARE_TEXT_KEY);
        const statement = !!file && isStatementFile(file);
        if (file) {
            await cache.put(SHARE_FILE_KEY, new Response(file, {
                headers: {
                    "Content-Type": file.type || (statement ? "application/octet-stream" : "image/png"),
                    "X-File-Name": encodeURIComponent(file.name || (statement ? "shared-statement" : "shared-screenshot"))
                }
            }));
        } else if (text) {
            await cache.put(SHARE_TEXT_KEY, new Response(text, { headers: { "Content-Type": "text/plain" } }));
        } else {
            throw new Error("Nothing was shared");
        }
        appUrl.searchParams.set("shared", statement ? "statement" : "receipt");
    } catch (error) {
        appUrl.searchParams.set("shared", "failed");
    }
    return Response.redirect(appUrl.href, 303);
}

self.addEventListener("fetch", event => {
    if (!isShareRequest(event.request.url)) {
        if (isAppFile(event.request)) event.respondWith(appFile(event));
        return;
    }
    if (event.request.method === "POST") {
        event.respondWith(receiveShare(event.request));
    } else {
        // Opened by hand: just the app.
        event.respondWith(Response.redirect(new URL("./", self.registration.scope).href, 303));
    }
});
