// ==================== FILE: featureGuide.js ====================
//
// The ? help sheet and the Money guide page. Both read the one
// list of terms in guideTerms.js.
//
//   helpButton("spareCash")      a small ? that opens one term
//   showFeatureGuide("spareCash") opens the help sheet on a term
//   openMoneyGuide()             opens the searchable list
//
// One bottom sheet (#featureGuideModal) shows either the list or
// a term. Tapping a "Not the same as" chip or a list row moves
// forward; the back arrow returns, like a banking app.

let guideHistory = [];
let guideSearchText = "";

// ---------- ? button ----------

// inline: the smaller ? that sits beside a label's text.
function helpButton(key, { inline = false } = {}) {
    const term = getGuideTerm(key);
    const name = term ? term.title : "this";
    return `<button type="button" class="info-button guide-q${inline ? " guide-q-inline" : ""}" onclick="event.preventDefault(); event.stopPropagation(); showFeatureGuide('${key}')" aria-label="What is ${escapeHtml(name)}?">?</button>`;
}

// Words followed by a ?: the last word and the ? are kept
// together, so when the words wrap the ? never ends up alone on
// a line. labelWithHelp("Safe to Spend", "safeToSpend") gives
// "Safe to <nowrap>Spend ?</nowrap>".
function labelWithHelp(text, key) {
    const words = String(text == null ? "" : text).trim().split(/\s+/);
    const last = words.pop() || "";
    const lead = words.length ? `${escapeHtml(words.join(" "))} ` : "";
    return `${lead}<span class="help-glue">${escapeHtml(last)} ${helpButton(key, { inline: true })}</span>`;
}

// A label that is itself the way to its explanation: tap the
// words (dotted underline), no extra "?". Used for figures and
// tags (Safe to Spend, Worked, Debt reduction) so a screen isn't
// covered in question marks. Forms and card titles keep the ?.
function tapLabel(text, key) {
    const term = getGuideTerm(key);
    const label = escapeHtml(String(text == null ? "" : text).trim());
    if (!term) return label;
    return `<button type="button" class="term-link" aria-haspopup="dialog" title="What is ${escapeHtml(term.title)}?" onclick="event.preventDefault(); event.stopPropagation(); showFeatureGuide('${key}')">${label}</button>`;
}

// Static markup marks a heading, form label or Details row with
// data-guide="key"; a small ? is added beside its text.
function hydrateGuideButtons(root) {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    (root || document).querySelectorAll("[data-guide]").forEach(el => {
        if (el.dataset.guideDone) return;
        const key = el.dataset.guide;
        if (!getGuideTerm(key)) return;
        // A Details row keeps its title clean: the ? becomes a
        // "What is …?" line at the top of the opened row.
        if (el.tagName === "DETAILS") {
            const summary = el.querySelector("summary");
            if (!summary) return;
            summary.insertAdjacentHTML("afterend", detailHelpLink(key));
            el.dataset.guideDone = "1";
            return;
        }
        const host = el;
        glueHelpToLastWord(host, helpButton(key, { inline: true }));
        el.dataset.guideDone = "1";
    });
}

function detailHelpLink(key) {
    const term = getGuideTerm(key);
    return `<button type="button" class="detail-help" aria-haspopup="dialog" onclick="showFeatureGuide('${key}')">${icon("circle-help", "ico-sm")}<span>What is ${escapeHtml(term.title)}?</span></button>`;
}

// Puts the ? right after the last word of `host`, inside a
// no-wrap span with that word.
function glueHelpToLastWord(host, buttonHtml) {
    let node = host.lastChild;
    while (node && node.nodeType === 3 && !node.nodeValue.trim()) node = node.previousSibling;
    if (!node || node.nodeType !== 3 || !document.createElement) {
        host.insertAdjacentHTML("beforeend", buttonHtml);
        return;
    }
    // Plain wording first: it matches whole labels only.
    const lead = (node.nodeValue.match(/^\s*/) || [""])[0];
    const plain = typeof plainText === "function" ? plainText(node.nodeValue) : node.nodeValue;
    const text = (plain === node.nodeValue ? node.nodeValue : lead + plain).replace(/\s+$/, "");
    const cut = text.search(/\S+$/);
    const glue = document.createElement("span");
    glue.className = "help-glue";
    glue.textContent = `${text.slice(cut)} `;
    node.nodeValue = text.slice(0, cut);
    node.parentNode.insertBefore(glue, node.nextSibling);
    glue.insertAdjacentHTML("beforeend", buttonHtml);
}

// ---------- Plain wording on screen ----------
// Engine text is kept as stored (Advisor Memory matches it word
// for word); anything on screen that exactly matches a line in
// PLAIN_WORDING (guideTerms.js) is shown in its plain version.
const PLAIN_WORDING_SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "OPTION"]);

function applyPlainWording(root) {
    if (!root || typeof document === "undefined" || !document.createTreeWalker) return;
    if (root.nodeType === 3) {
        replacePlainTextNode(root);
        return;
    }
    if (root.nodeType !== 1 || PLAIN_WORDING_SKIP.has(root.tagName)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(replacePlainTextNode);
}

function replacePlainTextNode(node) {
    const text = node.nodeValue;
    if (!text || text.trim().length < 8) return;
    if (node.parentNode && PLAIN_WORDING_SKIP.has(node.parentNode.tagName)) return;
    const plain = plainText(text);
    if (plain !== text) node.nodeValue = plain;
}

function watchPlainWording() {
    if (typeof MutationObserver === "undefined" || !document.body) return;
    applyPlainWording(document.body);
    new MutationObserver(mutations => {
        mutations.forEach(mutation => mutation.addedNodes.forEach(applyPlainWording));
    }).observe(document.body, { childList: true, subtree: true });
}

// ---------- Rendering ----------

function renderGuideExample(example) {
    if (!example) return "";
    if (typeof example === "string") {
        return `<div class="guide-example"><p>${escapeHtml(example)}</p></div>`;
    }
    // "Name: situation" rows (Money modes, account roles) are
    // cases, not sums: the name on top, the situation under it in
    // grey and the outcome on the right, each row on its own line.
    const caseRow = label => String(label).match(/^([^:₱]{2,24}):\s+(.+)$/);
    const list = example.rows || [];
    const isCases = list.length > 1 && list.filter(([label]) => caseRow(label)).length >= list.length / 2;
    const rows = list.map(([label, value]) => {
        if (isCases) {
            const parts = caseRow(label) || [null, label, ""];
            return `<div class="guide-case-row"><div class="guide-case-text"><b>${escapeHtml(parts[1])}</b>${parts[2] ? `<span>${escapeHtml(parts[2])}</span>` : ""}</div><span class="guide-case-value">${escapeHtml(value)}</span></div>`;
        }
        return `<div class="guide-eq-row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`;
    }).join("");
    const total = example.total
        ? `<div class="guide-eq-row guide-eq-total"><span>${escapeHtml(example.total[0])}</span><span>${escapeHtml(example.total[1])}</span></div>`
        : "";
    return `<div class="guide-example">
        ${example.intro ? `<p>${escapeHtml(example.intro)}</p>` : ""}
        ${rows || total ? `<div class="${isCases ? "guide-cases" : "guide-eq"}">${rows}${total}</div>` : ""}
    </div>`;
}

// A dropdown's choices: what each one means, when to pick it and
// a peso example. One standard layout for every dropdown.
function renderGuideOptions(term) {
    const options = term.options || [];
    if (!options.length) return "";
    const rows = options.map(option => `<div class="guide-option">
            <div class="guide-option-name">${escapeHtml(option.label)}</div>
            <p class="guide-option-what">${escapeHtml(option.what)}</p>
            ${option.when ? `<p class="guide-option-when"><span>Pick it when</span> ${escapeHtml(option.when)}</p>` : ""}
            ${option.example ? `<p class="guide-option-eg">${escapeHtml(option.example)}</p>` : ""}
        </div>`).join("");
    return `<div class="guide-block">
            <div class="guide-label">${icon("list-checks", "ico-sm")} Your choices</div>
            <div class="guide-options">${rows}</div>
        </div>`;
}

function getGuideLive(term) {
    if (typeof term.live !== "function") return null;
    try {
        return term.live();
    } catch (error) {
        return null;
    }
}

function renderGuideLive(term) {
    const live = getGuideLive(term);
    if (!live || live.value == null || live.value === "") return "";
    return `<div class="guide-live ${live.tone ? `tone-${live.tone}` : ""}">
        <span class="guide-live-text">
            <small>${escapeHtml(live.label)}</small>
            ${live.note ? `<span>${escapeHtml(live.note)}</span>` : ""}
        </span>
        <strong>${escapeHtml(live.value)}</strong>
    </div>`;
}

function renderGuideHeader(kicker, title) {
    const back = guideHistory.length > 1
        ? `<button type="button" class="modal-close guide-back" onclick="guideBack()" aria-label="Back">${icon("arrow-left")}</button>`
        : "";
    return `<div class="guide-head">
        ${back}
        <span class="guide-kicker">${escapeHtml(kicker)}</span>
        <button type="button" class="modal-close" onclick="closeFeatureGuide()" aria-label="Close">${icon("x")}</button>
    </div>
    <h2 id="guideTitle" class="guide-title">${escapeHtml(title)}</h2>`;
}

function renderGuideTerm(term) {
    const group = GUIDE_GROUPS.find(item => item.key === term.group);
    const related = (term.related || [])
        .map(getGuideTerm)
        .filter(Boolean)
        .map(item => `<button type="button" class="guide-chip" onclick="openGuideTerm('${item.key}')">${escapeHtml(item.title)} ${icon("chevron-right", "ico-sm")}</button>`)
        .join("");

    return `${renderGuideHeader(`Money guide · ${group ? group.label : ""}`, term.title)}
        <p class="guide-lead">${escapeHtml(term.what)}</p>
        ${renderGuideLive(term)}
        ${renderGuideOptions(term)}
        <div class="guide-block">
            <div class="guide-label">${icon("star", "ico-sm")} Why it matters</div>
            <p class="guide-text">${escapeHtml(term.why)}</p>
        </div>
        <div class="guide-block">
            <div class="guide-label">${icon("banknote", "ico-sm")} Example</div>
            ${renderGuideExample(term.example)}
        </div>
        ${related ? `<div class="guide-block">
            <div class="guide-label">${icon("shuffle", "ico-sm")} Not the same as</div>
            <div class="guide-chips">${related}</div>
        </div>` : ""}
        ${term.formula ? `<div class="guide-block guide-formula">
            ${renderFold(`guideFormula`, "How it's worked out", `<p class="guide-text">${escapeHtml(term.formula)}</p>`)}
        </div>` : ""}
        <div class="guide-foot">
            <button type="button" class="btn-secondary" onclick="openMoneyGuide(true)">${icon("list-checks", "ico-sm")} All money terms</button>
            <button type="button" class="btn-primary" onclick="closeFeatureGuide()">Got it</button>
        </div>`;
}

function guideTermMatches(term, query) {
    if (!query) return true;
    const choices = (term.options || []).map(option => option.label).join(" ");
    const haystack = `${term.title} ${term.short} ${term.what} ${choices}`.toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word));
}

function renderGuideRow(term) {
    return `<button type="button" class="settings-row" onclick="openGuideTerm('${term.key}')">
        <span class="settings-icon">${icon(term.icon || "circle-help")}</span>
        <span class="settings-text">
            <span class="settings-title">${escapeHtml(term.title)}</span>
            <span class="settings-desc">${escapeHtml(term.short)}</span>
        </span>
        <span class="settings-chevron">${icon("chevron-right")}</span>
    </button>`;
}

function renderGuideGroups(query) {
    const html = GUIDE_GROUPS.map(group => {
        const terms = GUIDE_TERMS.filter(term => term.group === group.key && guideTermMatches(term, query));
        if (!terms.length) return "";
        return `<div class="settings-group-label">${escapeHtml(group.label)}</div>
            <div class="settings-group">${terms.map(renderGuideRow).join("")}</div>`;
    }).join("");
    return html || `<p class="guide-empty">No term matches "${escapeHtml(query)}". Try another word, like "cash" or "goal".</p>`;
}

function renderMoneyGuideList() {
    const tourRow = typeof startGuideTour === "function"
        ? `<button type="button" class="settings-row guide-tour-row" onclick="closeFeatureGuide(); startGuideTour()">
            <span class="settings-icon">${icon("compass")}</span>
            <span class="settings-text">
                <span class="settings-title">Take the 1-minute tour again</span>
                <span class="settings-desc">The four things to know on the Advisor page</span>
            </span>
            <span class="settings-chevron">${icon("chevron-right")}</span>
        </button>`
        : "";
    return `${renderGuideHeader("Help", "Money guide")}
        <p class="guide-text guide-intro">Every word the app uses, in plain language with a peso example. Tap any term.</p>
        <label class="guide-search">
            ${icon("search", "ico-sm")}
            <input type="search" id="guideSearch" placeholder='Search, e.g. "spare cash"' value="${escapeHtml(guideSearchText)}"
                oninput="filterMoneyGuide(this.value)" aria-label="Search money terms" autocomplete="off">
        </label>
        ${tourRow}
        <div id="guideGroups">${renderGuideGroups(guideSearchText)}</div>`;
}

function renderGuideView() {
    const body = document.getElementById("guideBody");
    if (!body) return;
    const view = guideHistory[guideHistory.length - 1];
    if (!view) return;
    if (view.type === "list") {
        body.innerHTML = renderMoneyGuideList();
    } else {
        const term = getGuideTerm(view.key);
        if (!term) return;
        body.innerHTML = renderGuideTerm(term);
    }
    const card = document.querySelector("#featureGuideModal .sheet-card");
    if (card && card.scrollTo) card.scrollTo(0, 0);
}

// ---------- Open, move, close ----------

function showGuideSheet() {
    const modal = document.getElementById("featureGuideModal");
    if (!modal) return;
    modal.classList.add("show");
    if (typeof bringPopupToFront === "function") bringPopupToFront(modal);
}

function showFeatureGuide(key) {
    const term = getGuideTerm(key);
    if (!term) return;
    guideHistory = [{ type: "term", key: term.key }];
    renderGuideView();
    showGuideSheet();
}

// From inside the sheet: keeps the way back.
function openGuideTerm(key) {
    const term = getGuideTerm(key);
    if (!term) return;
    guideHistory.push({ type: "term", key: term.key });
    renderGuideView();
}

function openMoneyGuide(fromSheet = false) {
    guideSearchText = "";
    if (fromSheet && guideHistory.length) {
        guideHistory.push({ type: "list" });
    } else {
        guideHistory = [{ type: "list" }];
    }
    renderGuideView();
    showGuideSheet();
}

function guideBack() {
    if (guideHistory.length > 1) guideHistory.pop();
    renderGuideView();
}

function filterMoneyGuide(text) {
    guideSearchText = text || "";
    const groups = document.getElementById("guideGroups");
    if (groups) groups.innerHTML = renderGuideGroups(guideSearchText.trim());
}

function closeFeatureGuide() {
    const modal = document.getElementById("featureGuideModal");
    if (modal) modal.classList.remove("show");
    guideHistory = [];
}

if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("DOMContentLoaded", () => {
        hydrateGuideButtons();
        watchPlainWording();
    });
    document.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        const modal = document.getElementById("featureGuideModal");
        if (modal && modal.classList.contains("show")) closeFeatureGuide();
    });
}
