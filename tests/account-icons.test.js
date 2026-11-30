// Account icons: plain outline badges by default (no bank brand
// colours) and an optional icon per account.
//
// Run: node --test tests/*.test.js

const test = require("node:test");
const assert = require("node:assert/strict");
const { createSandbox } = require("./harness");

const plain = value => JSON.parse(JSON.stringify(value));

test("account icons: default badge is plain initials, never a bank colour", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    const html = sb.get('renderBankBadge({ accountId: "A1", accountName: "BPI Savings", icon: "" })');
    assert.match(html, /bank-badge bank-badge-plain/);
    assert.match(html, />BPI</);
    assert.doesNotMatch(html, /background:/);
    assert.match(sb.get('renderBankBadge({ accountName: "MariBank", icon: "" })'), />Mari</);
});

test("account icons: saved choices are read and cleaned", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    assert.deepEqual(plain(sb.get('parseAccountIcon("icon:piggy-bank")')), { kind: "icon", value: "piggy-bank", color: "" });
    assert.deepEqual(plain(sb.get('parseAccountIcon("icon:not-an-icon")')), { kind: "auto", value: "", color: "" });
    assert.deepEqual(plain(sb.get('parseAccountIcon("initials:<b>Home")')), { kind: "initials", value: "bHom", color: "" });
    assert.equal(sb.get('formatAccountIcon({ kind: "initials", value: "Ka Ren" })'), "initials:KaRe");
    assert.match(sb.get('renderBankBadge({ accountName: "Metrobank", icon: "icon:piggy-bank" })'), /bank-badge-icon[\s\S]*<svg/);
    assert.match(sb.get('renderBankBadge({ accountName: "Home", type: "Housing Loan", icon: "plain" })'), /<svg/);
    assert.doesNotMatch(sb.get('renderBankBadge({ accountName: "X", icon: "initials:<b>" })'), /<b>/);
});

test("account icons: this device's copy is used only until the Sheet has the Icon column", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    sb.run('setAccountIconLocal("A1", "icon:wallet")');
    assert.equal(sb.get('getAccountIconChoice({ accountId: "A1" }).value'), "wallet");
    assert.equal(sb.get('getAccountIconChoice({ accountId: "A1", icon: "" }).kind'), "auto");
    sb.run('setAccountIconLocal("A1", "")');
    assert.equal(sb.get('getAccountIconChoice({ accountId: "A1" }).kind'), "auto");
});

test("account icons: an optional bright colour, or the bank's own", () => {
    const sb = createSandbox({ today: "2026-11-30T10:00:00" });
    assert.deepEqual(plain(sb.get('parseAccountIcon("icon:plane|teal")')), { kind: "icon", value: "plane", color: "teal" });
    assert.deepEqual(plain(sb.get('parseAccountIcon("auto|navy")')), { kind: "auto", value: "", color: "navy" });
    assert.equal(sb.get('parseAccountIcon("auto|clay").color'), "");
    assert.equal(sb.get('parseAccountIcon("plain|hotpink").color'), "");
    assert.equal(sb.get('formatAccountIcon({ kind: "auto", value: "", color: "red" })'), "auto|red");
    assert.equal(sb.get('formatAccountIcon({ kind: "initials", value: "Home", color: "" })'), "initials:Home");
    const html = sb.get('renderBankBadge({ accountName: "BPI Savings", icon: "auto|teal" })');
    assert.match(html, /bank-badge-toned/);
    assert.match(html, /--badge-tone:#0e7490/);
    assert.match(sb.get('renderBankBadge({ accountName: "BPI Savings", icon: "auto|bank" })'), /--badge-tone:#b11f24/);
    assert.doesNotMatch(sb.get('renderBankBadge({ accountName: "My Piggy", icon: "auto|bank" })'), /badge-tone/);
    assert.match(html, />BPI</);
});
