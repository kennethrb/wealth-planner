// Pop-up stacking: the pop-up opened last is always on top, so a
// pop-up opened from another one never lands behind it
// (popupStack.js). Back and Escape still close the top one first.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function makePage(ids) {
    const els = ids.map(id => {
        const classes = new Set();
        return {
            id, hidden: false, isConnected: true, style: { zIndex: "" },
            classList: { contains: c => classes.has(c), add: c => classes.add(c), remove: c => classes.delete(c) }
        };
    });
    const ctx = {
        console,
        document: {
            querySelectorAll: () => els,
            getElementById: id => els.find(el => el.id === id) || null
        },
        raised: [],
        raiseBackLayer(id) { ctx.raised.push(id); }
    };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "popupStack.js"), "utf8"), ctx);
    const open = id => { ctx.document.getElementById(id).classList.add("show"); ctx.syncPopupStack(); };
    const close = id => { ctx.document.getElementById(id).classList.remove("show"); ctx.syncPopupStack(); };
    const z = id => Number(ctx.document.getElementById(id).style.zIndex || 0);
    return { ctx, open, close, z };
}

// The detail sheet comes before Ask in the page, which is why
// "About the advice" used to open behind Ask your advisor.
const PAGE = ["detailSheet", "askSheet", "settingsSheet", "confirmModal", "featureGuideModal"];

test("a pop-up opened from another one sits on top, whatever the page order", () => {
    const { open, z } = makePage(PAGE);
    open("askSheet");
    open("detailSheet");
    assert.ok(z("detailSheet") > z("askSheet"));
    open("confirmModal");
    assert.ok(z("confirmModal") > z("detailSheet"));
});

test("pop-ups stay under the toasts and the app lock", () => {
    const { open, z } = makePage(PAGE);
    PAGE.forEach(open);
    PAGE.forEach(id => {
        assert.ok(z(id) >= 100000);
        assert.ok(z(id) < 900000, "under the tour, toasts (1000001) and app lock");
    });
});

test("a closed pop-up gives its layer back", () => {
    const { open, close, z, ctx } = makePage(PAGE);
    open("askSheet");
    open("detailSheet");
    close("detailSheet");
    assert.equal(ctx.document.getElementById("detailSheet").style.zIndex, "");
    open("settingsSheet");
    assert.ok(z("settingsSheet") > z("askSheet"));
});

test("a pop-up filled again while open under another comes to the top", () => {
    const { open, z, ctx } = makePage(PAGE);
    open("detailSheet");
    open("askSheet");
    // openDetailSheet() again from Ask: already open, so no change
    // to its classes; bringPopupToFront moves it up.
    ctx.bringPopupToFront("detailSheet");
    assert.ok(z("detailSheet") > z("askSheet"));
    assert.deepEqual([...ctx.raised], ["detailSheet"], "Back closes it first");
});

test("the app files load the stacking rule and every reused pop-up uses it", () => {
    const root = path.join(__dirname, "..");
    const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
    assert.ok(html.includes('<script src="popupStack.js"></script>'));
    assert.ok(html.indexOf("popupStack.js") < html.indexOf("backNav.js"));
    const read = f => fs.readFileSync(path.join(root, f), "utf8");
    assert.match(read("utils.js"), /function openDetailSheet[\s\S]*?bringPopupToFront/);
    assert.match(read("settings.js"), /function openSettings[\s\S]*?bringPopupToFront/);
    assert.match(read("tabs.js"), /function openAskSheet[\s\S]*?bringPopupToFront/);
    assert.match(read("featureGuide.js"), /function showGuideSheet[\s\S]*?bringPopupToFront/);
    // No fixed layers left that would beat the rule.
    const css = read("theme.css");
    assert.ok(!css.includes("is-over-receipt"));
    assert.ok(!/#featureGuideModal\s*\{\s*z-index/.test(css));
});

test("Escape uses the top pop-up from before any pop-up closed itself", () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "backNav.js"), "utf8");
    assert.match(src, /addEventListener\("keydown", noteBackNavEscapeTop, true\)/);
    assert.match(src, /const top = backNavEscapeTop;/);
});
