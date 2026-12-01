// Every dropdown and choice in the app has a ? that explains each
// option in plain words: what it means, when to pick it and, where
// it helps, a peso example.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const strip = value => String(value).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

// Dropdowns that need no ?: hidden month pickers, the activity
// account filter ("All accounts"), and the rate period, whose
// choices are explained on Interest Rate's ?.
const NO_HELP = new Set(["viewMonth", "viewYear", "transactionAccountFilter", "debtRatePer"]);

function optionLabels(selectId) {
    const block = html.match(new RegExp(`<select[^>]*id="${selectId}"[\\s\\S]*?</select>`));
    assert.ok(block, selectId);
    return [...block[0].matchAll(/<option[^>]*>([\s\S]*?)<\/option>/g)].map(m => strip(m[1]));
}

function guideOptions(sb, key) {
    return sb.get(`JSON.stringify((getGuideTerm("${key}").options || []).map(o => o.label))`);
}

test("every option entry is complete and plain", () => {
    const sb = createSandbox();
    const terms = JSON.parse(sb.get("JSON.stringify(GUIDE_TERMS.filter(t => t.options))"));
    assert.ok(terms.length >= 15, `terms with choices: ${terms.length}`);
    terms.forEach(term => term.options.forEach(option => {
        assert.ok(option.label && option.what, `${term.key}: ${option.label}`);
        assert.ok(option.when, `${term.key}: ${option.label} says when to pick it`);
        assert.doesNotMatch(`${option.what} ${option.when}`, /deployable capital|liquidity|wealth acceleration/i, term.key);
    }));
});

test("every dropdown in the page has a ? beside its label", () => {
    const selects = [...html.matchAll(/<select[^>]*id="([^"]+)"/g)].map(m => m[1]);
    assert.ok(selects.length >= 20);
    selects.filter(id => !NO_HELP.has(id)).forEach(id => {
        const label = html.match(new RegExp(`<label[^>]*for="${id}"[^>]*>([\\s\\S]*?)</label>`));
        assert.ok(label, `${id} has a label`);
        assert.match(label[0], /data-guide="[^"]+"/, `${id}'s label has a ?`);
    });
});

test("dropdowns and choices drawn by code have a ? too", () => {
    const checks = [
        ["setup.js", /labelWithHelp\("What is this account for\?", "accountRoles"\)/],
        ["setup.js", /labelWithHelp\("Its job", "accountRoles"\)/],
        ["setup.js", /labelWithHelp\("Kind", "accountCategory"\)/],
        ["setup.js", /labelWithHelp\("Paid from", "whichAccount"\)/],
        ["setup.js", /labelWithHelp\("Category", "category"\)/],
        ["setup.js", /labelWithHelp\("You're paid", "payFrequency"\)/],
        ["setup.js", /labelWithHelp\("How steady is your income\?", "incomeStability"\)/],
        ["setup.js", /labelWithHelp\("Comfort with investment ups and downs", "investingStyle"\)/],
        ["setup.js", /labelWithHelp\("People who rely on you", "dependents"\)/],
        ["setup.js", /labelWithHelp\("Safety cushion", "emergencyCushion"\)/],
        ["setup.js", /labelWithHelp\("Rank what matters most after safety", "spareCashSplit"\)/],
        ["settings.js", /labelWithHelp\("Appearance", "appearance"\)/],
        ["intelligence.js", /labelWithHelp\("Category", "category"\)/],
        ["monthlyWealthPlanEngine.js", /labelWithHelp\("Month", "planMonth"\)/]
    ];
    const sb = createSandbox();
    checks.forEach(([file, pattern]) => {
        const source = fs.readFileSync(path.join(ROOT, file), "utf8");
        assert.match(source, pattern, file);
        const key = String(pattern).match(/"(\w+)"\\\)/)[1];
        assert.ok(sb.get(`Boolean(getGuideTerm("${key}"))`), `${file} uses term ${key}`);
    });
});

test("the guide explains exactly the choices each dropdown offers", () => {
    const sb = createSandbox();
    const same = (key, labels) => assert.deepEqual(JSON.parse(guideOptions(sb, key)), labels, key);
    same("assetLiability", optionLabels("netWorthType"));
    same("protectedAccount", optionLabels("accountProtected"));
    same("goalType", optionLabels("goalMode"));
    same("goalPurpose", optionLabels("goalProtectionRole"));
    same("commitmentType", optionLabels("billCommitmentType"));
    same("budgetType", optionLabels("txBudgetType"));
    same("amountType", optionLabels("billAmountType"));
    same("interestRate", optionLabels("debtRatePer"));
    same("accountCategory", JSON.parse(sb.get("JSON.stringify(Object.values(ACCOUNT_TYPES).map(t => t.name))")));
    same("accountRoles", JSON.parse(sb.get("JSON.stringify(Object.values(ACCOUNT_ROLES).map(r => r.label))")));
    same("investingStyle", JSON.parse(sb.get("JSON.stringify(Object.values(RISK_LEVELS).map(r => r.label))")));
    same("incomeStability", JSON.parse(sb.get("JSON.stringify(Object.values(INCOME_STABILITY).map(r => r.label))")));
    same("payFrequency", ["Once a month", "Twice a month", "It varies"]);
    same("appearance", ["Auto", "Light", "Dark"]);
    // Bill and category forms offer a subset of the five types.
    const five = JSON.parse(guideOptions(sb, "budgetType"));
    optionLabels("billBudgetType").concat(optionLabels("modalBudgetType"))
        .forEach(label => assert.ok(five.includes(label), label));
});

test("the help sheet lists each choice with when to pick it", () => {
    const sb = createSandbox();
    sb.run("showFeatureGuide('goalType')");
    const body = strip(sb.elements.guideBody.innerHTML);
    assert.match(body, /Your choices/);
    assert.match(body, /Tracked goal .*Pick it when/);
    assert.match(body, /Separate account .*payoff goal/);
    assert.match(body, /Neither kind moves on its own when you record activity/);
    // Terms without choices look as before.
    sb.run("showFeatureGuide('spareCash')");
    assert.doesNotMatch(strip(sb.elements.guideBody.innerHTML), /Your choices/);
});

test("Money guide search finds a term by one of its choices", () => {
    const sb = createSandbox();
    assert.equal(sb.get("guideTermMatches(getGuideTerm('commitmentType'), 'lifestyle')"), true);
    assert.equal(sb.get("guideTermMatches(getGuideTerm('accountCategory'), 'housing loan')"), true);
});

test("goal form: Tracked shows Saved so far, Separate account shows the linked account", () => {
    const sb = createSandbox();
    sb.load({
        accounts: [
            { accountId: "ACC_SAV", accountName: "Travel Fund", type: "Savings", assetClass: "Savings", netWorthType: "Asset", openingBalance: 40000, active: true },
            { accountId: "ACC_HOUSE", accountName: "Housing Loan", type: "Housing Loan", assetClass: "Housing Loan", netWorthType: "Liability", openingBalance: 639437.53, active: true }
        ]
    });
    const el = id => sb.get(`document.getElementById("${id}")`);

    el("goalMode").value = "VIRTUAL";
    sb.run("updateGoalFormFields()");
    assert.equal(el("goalCurrentGroup").hidden, false);
    assert.equal(el("goalAccountGroup").hidden, true);
    el("goalCurrent").value = "15000";
    assert.equal(sb.get("getGoalFormCurrent('VIRTUAL', null)"), 15000);

    el("goalMode").value = "PROTECTED";
    el("goalAccountId").value = "ACC_HOUSE";
    sb.run("updateGoalFormFields()");
    assert.equal(el("goalCurrentGroup").hidden, true);
    assert.equal(el("goalAccountGroup").hidden, false);
    assert.match(el("goalAccountHelp").textContent, /Payoff goal: progress is your Target minus what you still owe \(₱639,438 now\)/);
    // A Separate-account goal keeps its stored amount.
    assert.equal(sb.get("getGoalFormCurrent('PROTECTED', { current: 5 })"), 5);

    el("goalAccountId").value = "ACC_SAV";
    sb.run("updateGoalFormFields()");
    assert.match(el("goalAccountHelp").textContent, /Progress is this account's balance \(₱40,000 now\)/);
});
