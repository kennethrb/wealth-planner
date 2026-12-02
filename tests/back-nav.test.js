// Back button: each open pop-up has its own Back step, so Back
// closes the pop-up on top and nothing else (backNav.js).
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function makePage() {
    const overlays = {};
    const el = id => overlays[id] || (overlays[id] = {
        id, hidden: false,
        classes: new Set(),
        classList: {
            contains: c => overlays[id].classes.has(c),
            add: c => overlays[id].classes.add(c),
            remove: c => overlays[id].classes.delete(c)
        }
    });
    const entries = [{ state: null }];
    let index = 0;
    const listeners = {};
    const history = {
        get state() { return entries[index].state; },
        pushState(state) { entries.splice(index + 1); entries.push({ state }); index += 1; },
        replaceState(state) { entries[index] = { state }; },
        back() { if (index > 0) { index -= 1; listeners.popstate && listeners.popstate(); } }
    };
    const closed = [];
    const ctx = {
        console, setTimeout, clearTimeout, queueMicrotask: fn => fn(),
        location: { href: "http://x/#plan" },
        history,
        document: {
            getElementById: el,
            querySelector: () => null,
            body: { classList: { contains: () => false } }
        },
        closeCategoryManagerModal: () => { closed.push("categoryManagerModal"); el("categoryManagerModal").classList.remove("show"); },
        closeReceiptModal: () => { closed.push("receiptModal"); el("receiptModal").classList.remove("show"); }
    };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backNav.js"), "utf8"), ctx);
    const pressBack = () => { index -= 1; ctx.onBackNavPopState(); ctx.syncBackNav(); };
    return { ctx, el, entries: () => entries.length, depth: () => index, pressBack, closed, run: code => vm.runInContext(code, ctx) };
}

test("back nav: a pop-up over a pop-up gets its own Back step", () => {
    const page = makePage();
    page.el("receiptModal").classList.add("show");
    page.run("syncBackNav()");
    page.el("categoryManagerModal").classList.add("show");
    page.run("syncBackNav()");
    assert.equal(page.depth(), 2);

    page.pressBack();
    assert.deepEqual(page.closed, ["categoryManagerModal"]);
    assert.ok(page.el("receiptModal").classList.contains("show"), "Scan Receipt stays open");
    assert.equal(page.depth(), 1);

    page.pressBack();
    assert.deepEqual(page.closed, ["categoryManagerModal", "receiptModal"]);
    assert.equal(page.depth(), 0);
});

test("back nav: closing with X takes the Back step off again", () => {
    const page = makePage();
    page.el("receiptModal").classList.add("show");
    page.run("syncBackNav()");
    assert.equal(page.depth(), 1);
    page.el("receiptModal").classList.remove("show");
    page.run("syncBackNav()");
    assert.equal(page.depth(), 0, "next Back goes to the last tab, not a dead step");
});

test("back nav: a pop-up that stays open keeps its Back step", () => {
    const page = makePage();
    page.run(`BACK_LAYERS.find(l => l.id === "receiptModal").back = () => {}`);
    page.el("receiptModal").classList.add("show");
    page.run("syncBackNav()");
    page.pressBack();
    assert.equal(page.depth(), 1);
});

// The detail sheet shows many pages (breakdown, a cash need, the
// payday check). A page opened from another goes back to it.
function sheetPage() {
    const page = makePage();
    page.run(`
        var shown = [];
        function openDetailSheet(title) {
            const sheet = document.getElementById("detailSheet");
            noteDetailSheetPage(sheet.classList.contains("show"));
            sheet.classList.add("show");
            shown.push(title);
        }
        function closeDetailSheet() {
            forgetDetailSheetPages();
            document.getElementById("detailSheet").classList.remove("show");
        }
        function openSafeToSpendBreakdown() { openDetailSheet("breakdown"); }
        function openCashNeed(id) { openDetailSheet("need " + id); }
        function openNextPayCheck() { openDetailSheet("next pay"); }
        wrapDetailSheetOpeners(globalThis);
    `);
    const open = code => { page.run(code); page.run("syncBackNav()"); };
    const title = () => page.run("document.getElementById('detailSheet').classList.contains('show') ? shown[shown.length - 1] : null");
    return { ...page, open, title };
}

test("back nav: Back from a cash need goes back to the breakdown, then closes", () => {
    const page = sheetPage();
    page.open("openSafeToSpendBreakdown()");
    page.open("openCashNeed('WM')");
    assert.equal(page.title(), "need WM");
    assert.equal(page.depth(), 1);

    page.pressBack();
    assert.equal(page.title(), "breakdown");
    assert.equal(page.depth(), 1);

    page.pressBack();
    assert.equal(page.title(), null);
    assert.equal(page.depth(), 0);
});

test("back nav: going back to a page with Done drops the pages above it", () => {
    const page = sheetPage();
    page.open("openSafeToSpendBreakdown()");
    page.open("openCashNeed('WM')");
    page.open("openSafeToSpendBreakdown()");
    assert.equal(page.title(), "breakdown");
    page.pressBack();
    assert.equal(page.title(), null);
});

test("back nav: drawing the same page again (a save) adds no Back step", () => {
    const page = sheetPage();
    page.open("openSafeToSpendBreakdown()");
    page.open("openCashNeed('WM')");
    page.open("openCashNeed('WM')");
    page.pressBack();
    assert.equal(page.title(), "breakdown");
    page.pressBack();
    assert.equal(page.title(), null);
});

test("back nav: a closed sheet starts fresh next time", () => {
    const page = sheetPage();
    page.open("openSafeToSpendBreakdown()");
    page.open("openNextPayCheck()");
    page.open("closeDetailSheet()");
    assert.equal(page.run("detailSheetPages.length"), 0);
    page.open("openCashNeed('WM')");
    assert.equal(page.run("detailSheetPages.length"), 0);
    assert.equal(page.run("backInsideDetailSheet()"), false);
});
