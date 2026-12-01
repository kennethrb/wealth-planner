// Money guide: the ? help sheets, the term list, the first-run
// tour and the plain wording shown in place of engine jargon.
//
// Run: node --test tests/

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { createSandbox } = require("./harness");
const { SCENARIOS } = require("./scenarios");

const ROOT = path.join(__dirname, "..");

async function open(name) {
    const sb = createSandbox();
    sb.load(SCENARIOS[name]());
    sb.setView(2026, "Nov");
    await sb.refresh();
    return sb;
}

const text = (sb, id) =>
    sb.elements[id].innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("every term is complete: title, group, what, why and an example", () => {
    const sb = createSandbox();
    const terms = sb.get("GUIDE_TERMS.map(t => ({ key: t.key, title: t.title, group: t.group, what: t.what, why: t.why, short: t.short, example: t.example, related: t.related || [] }))");
    const groups = sb.get("GUIDE_GROUPS.map(g => g.key)");
    const keys = terms.map(t => t.key);

    assert.ok(terms.length >= 55, `expected the full glossary, got ${terms.length}`);
    assert.equal(new Set(keys).size, keys.length, "term keys are unique");
    terms.forEach(term => {
        assert.ok(term.title && term.what && term.why && term.short, term.key);
        assert.ok(term.example, `${term.key} has an example`);
        assert.ok(groups.includes(term.group), `${term.key} is in a known group`);
        term.related.forEach(other => assert.ok(keys.includes(other), `${term.key} links to ${other}`));
        // Plain language: none of the jargon the guide replaces.
        assert.doesNotMatch(`${term.what} ${term.why}`, /deployable capital|liquidity|wealth acceleration/i, term.key);
    });
    // Every group has terms, and Start here leads.
    groups.forEach(group => assert.ok(terms.some(t => t.group === group), group));
    assert.equal(terms.filter(t => t.group === "start").map(t => t.key).join(","),
        "safeToSpend,spareCash,emergencyCushion,reserveGap");
});

test("every ? in the app opens a term that exists", () => {
    const sb = createSandbox();
    const keys = new Set(sb.get("GUIDE_TERMS.map(t => t.key)"));
    const aliases = sb.get("GUIDE_KEY_ALIASES");

    const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const dataGuides = [...html.matchAll(/data-guide="([^"]+)"/g)].map(m => m[1]);
    assert.ok(dataGuides.length >= 28, `static ? count ${dataGuides.length}`);
    dataGuides.forEach(key => assert.ok(keys.has(key), `index.html data-guide="${key}"`));

    const used = [];
    fs.readdirSync(ROOT).filter(f => f.endsWith(".js")).forEach(file => {
        // Code only: comments may show the call shape.
        const source = fs.readFileSync(path.join(ROOT, file), "utf8").replace(/^\s*\/\/.*$/gm, "");
        for (const m of source.matchAll(/helpButton\("([^"$]+)"/g)) used.push([file, m[1]]);
        for (const m of source.matchAll(/showFeatureGuide\('([^'$]+)'\)/g)) used.push([file, m[1]]);
        for (const m of source.matchAll(/tapLabel\([^,]+, "([^"$]+)"\)/g)) used.push([file, m[1]]);
    });
    assert.ok(used.length >= 15, `dynamic ? count ${used.length}`);
    used.forEach(([file, key]) =>
        assert.ok(keys.has(aliases[key] || key), `${file} uses unknown term "${key}"`));
});

test("old ? keys still open the right term", () => {
    const sb = createSandbox();
    assert.equal(sb.get("getGuideTerm('networth').key"), "netWorth");
    assert.equal(sb.get("getGuideTerm('deployableCapital').key"), "spareCash");
    assert.equal(sb.get("getGuideTerm('wealthAdvisor').key"), "doThisNext");
    assert.equal(sb.get("getGuideTerm('nope')"), null);
});

test("the help sheet shows your own number, the example and what it is not", async () => {
    const sb = await open("idleCash");
    sb.run("showFeatureGuide('spareCash')");
    const sheet = text(sb, "guideBody");
    const spare = Math.round(sb.get("getSpareCash().amount"));
    assert.match(sheet, /Spare Cash/);
    assert.match(sheet, new RegExp(`Your Spare Cash right now .*₱${spare.toLocaleString("en-US")}`));
    // No debt? Then no "0% debt": only the shares that apply.
    assert.doesNotMatch(sheet, / 0% /);
    assert.match(sheet, /Why it matters/);
    assert.match(sheet, /₱200,000 .*₱139,000/);
    assert.match(sheet, /Not the same as .*Safe to Spend/);
    assert.match(sheet, /How it's worked out/);
    assert.doesNotMatch(sheet, /NaN|undefined|Infinity/);
});

test("live numbers never break a sheet, even with no data", async () => {
    for (const name of ["empty", "idleCash", "protectionGap", "creditCard"]) {
        const sb = await open(name);
        const keys = sb.get("GUIDE_TERMS.map(t => t.key)");
        keys.forEach(key => {
            sb.run(`showFeatureGuide(${JSON.stringify(key)})`);
            const sheet = text(sb, "guideBody");
            assert.doesNotMatch(sheet, /NaN|undefined|Infinity|\[object/, `${name}/${key}`);
        });
        assert.equal(sb.errors.length, 0, `${name}: ${sb.errors.join(" | ")}`);
    }
});

test("Reserve Gap help reads your gap while the cushion is short", async () => {
    const sb = await open("protectionGap");
    sb.run("showFeatureGuide('reserveGap')");
    const gap = Math.round(sb.get("getCapitalPosition().bufferShortfall"));
    assert.ok(gap > 0);
    assert.match(text(sb, "guideBody"), new RegExp(`Your Reserve Gap right now .*₱${gap.toLocaleString("en-US")}`));
});

test("the Money guide lists every term by group and search narrows it", () => {
    const sb = createSandbox();
    sb.run("openMoneyGuide()");
    const list = text(sb, "guideBody");
    sb.get("GUIDE_GROUPS.map(g => g.label)").forEach(label => assert.ok(list.includes(label), label));
    assert.match(list, /Take the 1-minute tour again/);

    sb.run("filterMoneyGuide('windfall')");
    const found = text(sb, "guideGroups");
    assert.match(found, /Windfall/);
    assert.doesNotMatch(found, /Safe to Spend/);

    sb.run("filterMoneyGuide('zzzz')");
    assert.match(text(sb, "guideGroups"), /No term matches/);
});

test("moving from the list to a term keeps the way back", () => {
    const sb = createSandbox();
    sb.run("openMoneyGuide(); openGuideTerm('spareCash'); openGuideTerm('safeToSpend')");
    assert.equal(sb.get("guideHistory.length"), 3);
    assert.match(text(sb, "guideBody"), /Safe to Spend/);
    assert.match(sb.elements.guideBody.innerHTML, /aria-label="Back"/);
    sb.run("guideBack()");
    assert.match(text(sb, "guideBody"), /Spare Cash/);
    sb.run("guideBack()");
    assert.match(text(sb, "guideBody"), /Money guide/);
});

test("engine jargon is shown in plain words, stored text is not changed", async () => {
    const sb = await open("idleCash");
    const headline = sb.get("loadMonthlyWealthBrief().headline");
    assert.equal(headline, "Deploy Available Capital", "the engine keeps its wording for Advisor Memory");
    const card = text(sb, "wealthAdvisor");
    assert.match(card, /Put your spare cash to work/);
    assert.doesNotMatch(card, /Deploy Available Capital|wealth acceleration/);
    assert.match(card, /Growing well \? Do this next Put your spare cash to work/);

    assert.equal(sb.get("plainText('Prioritize highest ROI goal')"), "Start with the goal that helps you most");
    assert.equal(sb.get("plainText('  Allocate deployable capital ')"), "Split your spare cash between goals, debt and investing");
    assert.equal(sb.get("plainText('Pay ₱15,000 to Visa')"), "Pay ₱15,000 to Visa");
    assert.equal(sb.get("plainMode('PROTECTION MODE')"), "Protect first");
    assert.equal(sb.get("plainText(' Cash Flow Command Center ')"), "Cash Flow");
});

test("advisor numbers, opportunities and results each open their explanation", async () => {
    const sb = await open("idleCash");
    const hero = sb.elements.wealthAdvisor.innerHTML;
    ["moneyModes", "safeToSpend", "payCycle", "spareCash", "confidence"].forEach(key =>
        assert.ok(hero.includes(`showFeatureGuide('${key}')`), key));
    // Ask your advisor has its own card under the advice.
    assert.ok(sb.elements.askAdvisorCard.innerHTML.includes("showFeatureGuide('askAdvisor')"));

    const opps = sb.elements.advisorOpportunities.innerHTML;
    assert.ok(opps.includes("showFeatureGuide('opportunities')"));
    assert.ok(opps.includes("showFeatureGuide('investmentDeployment')"));
    assert.ok(opps.includes("showFeatureGuide('debtReduction')"));

    const review = sb.elements.advisorReview.innerHTML;
    ["recommendations", "actedOn", "worked", "measuring"].forEach(key =>
        assert.ok(review.includes(`showFeatureGuide('${key}')`), key));

    const gap = await open("protectionGap");
    assert.ok(gap.elements.wealthAdvisor.innerHTML.includes("showFeatureGuide('reserveGap')"));
});

test("the tour shows once per device, only after setup and with accounts", () => {
    const sb = createSandbox();
    assert.equal(sb.get("hasSeenGuideTour()"), false);
    sb.run("endGuideTour()");
    assert.equal(sb.get("hasSeenGuideTour()"), true);
    assert.equal(sb.context.localStorage.getItem("wpGuideTourDone"), "1");

    // The Safe to Spend step adapts to the third line: Reserve Gap
    // or Spare Cash.
    const gapBox = createSandbox();
    gapBox.load(SCENARIOS.protectionGap());
    assert.match(gapBox.get("getGuideTourSteps()[1].note"), /Reserve Gap/);
    const spareBox = createSandbox();
    spareBox.load(SCENARIOS.idleCash());
    assert.match(spareBox.get("getGuideTourSteps()[1].note"), /Spare Cash/);
});

test("the tour walks the current screens: Home, then Plan, Activity, Wealth and Ask", async () => {
    const sb = await open("idleCash");
    const steps = JSON.parse(sb.get("JSON.stringify(getGuideTourSteps())"));
    assert.deepEqual(steps.map(step => step.title), [
        "Your one next step",
        "What you can spend until payday",
        "Add an expense in seconds",
        "Plan: your month on one page",
        "Activity: where your money went",
        "Wealth: watch it grow",
        "Ask, or tap any ?"
    ]);
    // Home steps point at what renderWealthAdvisor and index.html
    // draw; tab bar steps point at the nav links in index.html.
    const html = require("fs").readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
    assert.ok(html.includes('data-tab-link="plan"'));
    assert.ok(html.includes('data-tab-link="activity"'));
    assert.ok(html.includes('data-tab-link="wealth"'));
    assert.ok(html.includes('nav-item nav-ask'));
    assert.ok(html.includes('class="quick-action"'));
    const home = sb.elements.wealthAdvisor.innerHTML;
    assert.ok(home.includes("spend-card"));
    assert.ok(home.includes("advisor-hero-title"));
    // No step still talks about the old Advisor page.
    steps.forEach(step => assert.doesNotMatch(`${step.title} ${step.text} ${step.note}`, /Advisor page|money mode/i));
});

test("a ? stays glued to the last word of its label", () => {
    const sb = createSandbox();
    const html = sb.get("labelWithHelp('Safe to Spend', 'safeToSpend')");
    assert.match(html, /^Safe to <span class="help-glue">Spend <button[^>]*showFeatureGuide\('safeToSpend'\)/);
});

test("Money modes example lists one mode per row", () => {
    const sb = createSandbox();
    const html = sb.get("renderGuideExample(getGuideTerm('moneyModes').example)");
    assert.match(html, /class="guide-cases"/);
    assert.equal((html.match(/class="guide-case-row"/g) || []).length, 5);
    assert.match(html, /<b>Protect first<\/b><span>₱2,000 cash, ₱43,000 bills before payday<\/span><\/div><span class="guide-case-value">Keep cash<\/span>/);
    // Sums keep the plain rows.
    assert.doesNotMatch(sb.get("renderGuideExample(getGuideTerm('safeToSpend').example)"), /guide-case/);
});
