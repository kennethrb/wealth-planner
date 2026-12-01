// App lock (appLock.js):
//
// 1. The PIN is never stored, only a salted hash.
// 2. Easy PINs (1111, 1234, 654321, 1212) are refused.
// 3. Wrong PINs are counted; after 5 there is a wait that grows.
// 4. The app locks on open, but not on a reload moments after use,
//    and after the chosen time away.
// 5. Forgot PIN removes the data on this phone and the lock.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");

const ROOT = path.join(__dirname, "..");

async function setPin(sb, pin, extra = {}) {
    sb.context.__pin = pin;
    sb.context.__extra = extra;
    await sb.run(`(async () => {
        const pin = await makePinRecord(__pin);
        saveAppLock(Object.assign({ v: 1, enabled: true, pin, failed: 0, waitUntil: 0, after: 0 }, __extra));
    })()`);
}

test("the PIN is kept only as a salted hash", async () => {
    const sb = createSandbox();
    await setPin(sb, "482916");
    const saved = sb.run(`localStorage.getItem("wpAppLock")`);
    assert.ok(!saved.includes("482916"), "PIN must not be stored");
    const lock = JSON.parse(saved);
    assert.equal(lock.pin.length, 6);
    assert.ok(lock.pin.salt.length >= 20);
    assert.ok(lock.pin.iterations >= 100000);

    // Same PIN, new salt: a different hash.
    const again = await sb.run(`makePinRecord("482916")`);
    assert.notEqual(again.hash, lock.pin.hash);

    assert.equal((await sb.run(`checkPin("482916")`)).ok, true);
    assert.equal((await sb.run(`checkPin("482917")`)).ok, false);
});

test("easy PINs are refused", () => {
    const sb = createSandbox();
    for (const pin of ["1111", "000000", "1234", "123456", "4321", "654321", "7890", "1212", "121212"]) {
        assert.equal(sb.run(`isWeakPin("${pin}")`), true, pin);
    }
    for (const pin of ["4829", "482916", "1357", "905173"]) {
        assert.equal(sb.run(`isWeakPin("${pin}")`), false, pin);
    }
});

test("after 5 wrong PINs there is a wait, and it grows", async () => {
    const sb = createSandbox();
    await setPin(sb, "4829");
    const now = Date.now();
    for (let i = 1; i <= 4; i += 1) {
        const result = await sb.run(`checkPin("1357", ${now})`);
        assert.equal(result.ok, false);
        assert.equal(result.wait, 0);
        assert.equal(result.triesLeft, 5 - i);
    }
    const fifth = await sb.run(`checkPin("1357", ${now})`);
    assert.equal(fifth.wait, 60);

    // While waiting even the right PIN is not checked.
    const blocked = await sb.run(`checkPin("4829", ${now + 30000})`);
    assert.equal(blocked.ok, false);
    assert.equal(blocked.wait, 30);

    // The next wrong one waits 5 minutes.
    const sixth = await sb.run(`checkPin("1357", ${now + 61000})`);
    assert.equal(sixth.wait, 300);

    // A reload doesn't reset the count: it is kept on the phone.
    assert.equal(JSON.parse(sb.run(`localStorage.getItem("wpAppLock")`)).failed, 6);

    // The right PIN after the wait clears it.
    const ok = await sb.run(`checkPin("4829", ${now + 400000})`);
    assert.equal(ok.ok, true);
    assert.equal(JSON.parse(sb.run(`localStorage.getItem("wpAppLock")`)).failed, 0);
});

test("locks on open, not on a quick reload, and after the time away", () => {
    const sb = createSandbox();
    const now = 1_800_000_000_000;
    sb.context.__now = now;
    const lockOn = `({ enabled: true, pin: { hash: "x" }, after: 60 })`;
    assert.equal(sb.run(`shouldLockOnOpen(null, null, __now)`), false, "no lock set");
    assert.equal(sb.run(`shouldLockOnOpen(${lockOn}, null, __now)`), true, "fresh open");
    assert.equal(sb.run(`shouldLockOnOpen(${lockOn}, { at: __now - 20000 }, __now)`), false, "reload within 1 min");
    assert.equal(sb.run(`shouldLockOnOpen(${lockOn}, { at: __now - 61000 }, __now)`), true, "reload after 1 min");
    // "Now": a reload a few seconds later doesn't ask again.
    const lockNow = `({ enabled: true, pin: { hash: "x" }, after: 0 })`;
    assert.equal(sb.run(`shouldLockOnOpen(${lockNow}, { at: __now - 3000 }, __now)`), false);
    assert.equal(sb.run(`shouldLockOnOpen(${lockNow}, { at: __now - 9000 }, __now)`), true);

    assert.equal(sb.run(`shouldLockAfterAway(${lockOn}, 59000)`), false);
    assert.equal(sb.run(`shouldLockAfterAway(${lockOn}, 60000)`), true);
    assert.equal(sb.run(`getIdleLimitSeconds(${lockOn})`), 300);
    assert.equal(sb.run(`getIdleLimitSeconds({ enabled: true, after: 900 })`), 900);
});

test("the <head> script uses the same rule as appLock.js", () => {
    const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const head = html.slice(0, html.indexOf("</head>"));
    assert.ok(head.includes('localStorage.getItem("wpAppLock")'));
    assert.ok(head.includes('sessionStorage.getItem("wpLockSession")'));
    assert.ok(head.includes('classList.add("app-locked")'));
    assert.ok(head.includes('href="appLock.css"'), "lock styles load before the first paint");
    // The lock screen is the first thing in <body>.
    const body = html.slice(html.indexOf("<body"));
    assert.ok(body.indexOf('id="appLock"') < body.indexOf("<main"));
    const css = fs.readFileSync(path.join(ROOT, "appLock.css"), "utf8");
    assert.ok(css.includes("html.app-locked body > :not(#appLock)"));
});

test("Forgot PIN removes this phone's data and the lock", async () => {
    const sb = createSandbox();
    await setPin(sb, "4829");
    sb.run(`localStorage.setItem("wpDataCache:PERSONAL", "{}"); localStorage.setItem("wealthPlannerAccessKey", "k");`);
    sb.context.location = { reload() { sb.context.__reloaded = true; } };
    sb.context.document.documentElement = { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } };
    sb.run(`appLockResetDevice()`);
    assert.equal(sb.run(`localStorage.getItem("wpAppLock")`), null);
    assert.equal(sb.run(`localStorage.getItem("wpDataCache:PERSONAL")`), null);
    assert.equal(sb.context.__reloaded, true);
});

test("Settings shows the Security group", async () => {
    const sb = createSandbox();
    sb.load({});
    sb.run(fs.readFileSync(path.join(ROOT, "settings.js"), "utf8"));
    const off = sb.run(`renderAppLockSettings()`);
    assert.match(off, /App lock/);
    assert.match(off, /isn't your account sign-in yet/);
    await setPin(sb, "4829", { after: 300 });
    const on = sb.run(`renderAppLockSettings()`);
    assert.match(on, /4-digit PIN/);
    assert.match(on, /Change PIN/);
    assert.match(on, /after 5 minutes away/);
});

test("the phone's answer must say the user was verified", () => {
    const sb = createSandbox();
    const data = new Array(37).fill(0);
    data[32] = 0x01; // present only
    sb.context.__data = data;
    assert.equal(sb.run(`authenticatorVerifiedUser(new Uint8Array(__data).buffer)`), false);
    data[32] = 0x05; // present + verified
    assert.equal(sb.run(`authenticatorVerifiedUser(new Uint8Array(__data).buffer)`), true);
});
