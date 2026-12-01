/**
 * Wealth Planner service worker: sharing to the app only.
 *
 * Android sends a shared screenshot (Share → Wealth Planner) to
 * ./share-receipt as a form post. GitHub Pages can't take a post,
 * so this worker catches it, keeps the picture on this phone for
 * a moment (in the "wp-share-inbox" cache) and opens the app at
 * ./?shared=receipt, where shareReceipt.js picks it up and starts
 * Scan Receipt. Nothing leaves the phone.
 *
 * Everything else goes to the network exactly as before: this
 * worker never stores the app's own files, so an update on
 * GitHub Pages always shows up straight away.
 */

const SHARE_CACHE = "wp-share-inbox";
const SHARE_FILE_KEY = "./share-inbox/file";
const SHARE_TEXT_KEY = "./share-inbox/text";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

function isShareRequest(url) {
    return new URL(url).pathname.endsWith("/share-receipt");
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
        if (file) {
            await cache.put(SHARE_FILE_KEY, new Response(file, {
                headers: {
                    "Content-Type": file.type || "image/png",
                    "X-File-Name": encodeURIComponent(file.name || "shared-screenshot")
                }
            }));
        } else if (text) {
            await cache.put(SHARE_TEXT_KEY, new Response(text, { headers: { "Content-Type": "text/plain" } }));
        } else {
            throw new Error("Nothing was shared");
        }
        appUrl.searchParams.set("shared", "receipt");
    } catch (error) {
        appUrl.searchParams.set("shared", "failed");
    }
    return Response.redirect(appUrl.href, 303);
}

self.addEventListener("fetch", event => {
    if (!isShareRequest(event.request.url)) return;
    if (event.request.method === "POST") {
        event.respondWith(receiveShare(event.request));
    } else {
        // Opened by hand: just the app.
        event.respondWith(Response.redirect(new URL("./", self.registration.scope).href, 303));
    }
});
