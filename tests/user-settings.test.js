// Everything kept per person (profile, display choices, card
// interest rates, receipt helpers) goes through userSettings.js,
// so it can move into a subscriber's account in one place later.
//
//   - same storage names as before, so saved phones keep working
//   - unknown setting names are refused, not silently saved
//   - export / import round-trips every saved setting
//   - the "not financial advice" line shows under Ask the advisor
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");
const { SCENARIOS } = require("./scenarios");

test("settings keep the storage names already on phones", () => {
    const sb = createSandbox();
    sb.context.localStorage.setItem("wpProfile", JSON.stringify({ incomeStability: "steady" }));
    sb.context.localStorage.setItem("wpDebtRates", JSON.stringify({ PERSONAL: { ACC1: { rate: 3, per: "month" } } }));
    assert.equal(sb.run("getSavedProfile().incomeStability"), "steady");
    assert.equal(sb.run('readUserSettingObject("debtRates", {}).PERSONAL.ACC1.rate'), 3);

    sb.run('writeUserSetting("setupDismissed", "true")');
    assert.equal(sb.context.localStorage.getItem("wpSetupDismissed"), "true");
    assert.equal(sb.run("wasSetupDismissed()"), true);
});

test("unknown setting names are refused", () => {
    const sb = createSandbox();
    assert.throws(() => sb.run('writeUserSetting("accessKey", "x")'), /Unknown user setting/);
});

test("broken or missing saved values fall back safely", () => {
    const sb = createSandbox();
    sb.context.localStorage.setItem("wpReceiptStores", "{not json");
    assert.deepEqual(JSON.parse(sb.run('JSON.stringify(readUserSettingObject("receiptStores", {}))')), {});
    assert.equal(sb.run('readUserSetting("theme", "auto")'), "auto");
});

test("export and import carry every saved setting to a new device", () => {
    const first = createSandbox();
    first.run('writeUserSettingObject("profile", { riskLevel: "balanced" })');
    first.run('writeUserSetting("displayName", "Ana")');
    first.run('writeUserSettingObject("receiptCards", { PERSONAL: { "6475": "ACC_GC" } })');
    const exported = first.run("JSON.stringify(exportUserSettings())");
    assert.deepEqual(Object.keys(JSON.parse(exported)).sort(), ["displayName", "profile", "receiptCards"]);

    const second = createSandbox();
    second.context.__saved = JSON.parse(exported);
    second.run('importUserSettings(Object.assign({ notASetting: "x" }, __saved))');
    assert.equal(second.context.localStorage.getItem("wpDisplayName"), "Ana");
    assert.match(second.context.localStorage.getItem("wpReceiptCards"), /"6475":"ACC_GC"/);
    assert.equal(second.context.localStorage.getItem("notASetting"), null);
});

test("no script outside userSettings.js keeps personal settings by itself", () => {
    const root = path.join(__dirname, "..");
    const personal = ["profile.js", "preferences.js", "debtRates.js", "receipt.js", "setup.js", "settings.js"];
    personal.forEach(file => {
        const code = fs.readFileSync(path.join(root, file), "utf8");
        assert.doesNotMatch(code, /localStorage\.(get|set|remove)Item/, `${file} should use userSettings.js`);
    });
});

test("Ask the advisor shows the not-financial-advice line", async () => {
    const sb = createSandbox();
    sb.load(SCENARIOS[Object.keys(SCENARIOS)[0]]());
    sb.setView(2026, "Nov");
    await sb.refresh();
    const html = sb.run("renderAskAdvisorBox()");
    assert.match(html, /class="ask-notice"/);
    assert.match(html, /not financial advice/);
    assert.match(html, /About the advice/);
});
