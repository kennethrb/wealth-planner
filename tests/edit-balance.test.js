// Edit account: the balance field is the current balance, and a
// change is saved as a "Balance adjustment" in Activity (like the
// balance check), never by overwriting the opening balance.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");

test("edit account: a new balance becomes an adjustment, never a new opening balance", async () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    sb.load({
        accounts: [{ accountId: "A1", accountName: "BPI", netWorthType: "Asset", type: "Savings", assetClass: "Savings", openingBalance: 1000, active: true }],
        categories: [{ categoryId: "C1", budgetType: "Income", categoryName: "Balance adjustment" }]
    });
    sb.run('appData.accounts[0].currentBalance = 1500');
    sb.run('globalThis.__posts = []; apiPost = async (action, params) => { __posts.push({ action, params }); return { json: async () => ({ success: true }) }; }');
    await sb.run('adjustEditedBalance("A1", 1800)');
    const posts = JSON.parse(JSON.stringify(sb.get("__posts")));
    assert.equal(posts.length, 1);
    assert.equal(posts[0].action, "addTransaction");
    assert.equal(posts[0].params.amount, "300.00");
    assert.equal(posts[0].params.budgetType, "Income");
    assert.equal(posts[0].params.budgetPosition, "Balance adjustment");
    const src = require("fs").readFileSync(require("path").join(__dirname, "..", "accounts.js"), "utf8");
    const start = src.indexOf('action: "updateAccount"');
    const update = src.slice(start, src.indexOf("apiPostSearchParams", start));
    assert.doesNotMatch(update, /openingBalance|currentBalance/);
});
