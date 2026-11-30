// Tabs: each tab is its own screen, and every section of the
// page says which tab it lives on.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("old section links open the right tab", () => {
    const sb = createSandbox();
    assert.equal(sb.get("tabFromHash('#plan')"), "plan");
    assert.equal(sb.get("tabFromHash('#execution')"), "activity");
    assert.equal(sb.get("tabFromHash('#goals')"), "wealth");
    assert.equal(sb.get("tabFromHash('#intelligence')"), "details");
    assert.equal(sb.get("tabFromHash('#nonsense')"), "home");
    assert.equal(sb.get("tabFromHash('')"), "home");
});

test("every main section sits on exactly one tab", () => {
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    ["advisorWorkspace", "planWorkspace", "dashboardWorkspace", "intelligence", "billsSection", "execution", "goals"]
        .forEach(id => assert.match(main, new RegExp(`id="${id}"[^>]*data-tab="(home|plan|activity|wealth|details)"`), id));
    // Forms must open from any tab, so none sits inside a tab.
    ["accountModal", "goalModal", "billModal"].forEach(id =>
        assert.ok(!main.includes(`id="${id}"`), `${id} is outside the tabs`));
});

test("Ask your advisor is on Home and on every tab", () => {
    assert.match(html, /id="askAdvisorCard"/);
    assert.match(html, /class="nav-item nav-ask" onclick="openAskSheet\(\)"/);
    assert.match(html, /id="askSheet"/);
});
