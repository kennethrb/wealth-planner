/**
 * ============================================================
 * ACCOUNT ICONS
 * ============================================================
 *
 * Each account can show, in its badge:
 *   ""                -> automatic initials (BPI, MB, Mari ...)
 *   "initials:ABCD"   -> the person's own initials, up to 4
 *   "icon:piggy-bank" -> one of the line icons below
 *   "plain"           -> the plain icon for the account type
 *
 * The choice is saved with the account in the Sheet ("Icon"
 * column, added by Code.gs the first time it is needed). A copy
 * is kept on this device too, used only until Code.gs sends the
 * column back.
 * ============================================================
 */

const ACCOUNT_ICON_CHOICES = [
    "landmark", "wallet", "piggy-bank", "credit-card", "banknote", "coins",
    "trending-up", "chart-pie", "house", "car", "gem", "shield",
    "graduation-cap", "plane", "hand-coins", "target", "star", "tag"
];

const ACCOUNT_ICON_STORE = "accountIcons";

function readAccountIconStore() {
    const store = typeof readUserSettingObject === "function"
        ? readUserSettingObject(ACCOUNT_ICON_STORE, {})
        : {};
    return store && typeof store === "object" ? store : {};
}

// Turns a saved value into { kind, value }; anything unknown is automatic.
function parseAccountIcon(raw) {
    const text = String(raw || "").trim();
    if (text === "plain") return { kind: "plain", value: "" };
    if (text.startsWith("icon:")) {
        const name = text.slice(5);
        if (ACCOUNT_ICON_CHOICES.includes(name)) return { kind: "icon", value: name };
    }
    if (text.startsWith("initials:")) {
        const letters = cleanAccountInitials(text.slice(9));
        if (letters) return { kind: "initials", value: letters };
    }
    return { kind: "auto", value: "" };
}

function cleanAccountInitials(text) {
    return String(text || "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 4);
}

function formatAccountIcon(choice) {
    if (!choice || choice.kind === "auto") return "";
    if (choice.kind === "plain") return "plain";
    if (choice.kind === "icon") return `icon:${choice.value}`;
    const letters = cleanAccountInitials(choice.value);
    return letters ? `initials:${letters}` : "";
}

// The Sheet's choice wins once the Sheet has an Icon column
// (icon is then a string, even ""); before that, this device's copy.
function getAccountIconChoice(account) {
    if (!account) return { kind: "auto", value: "" };
    if (typeof account.icon === "string") return parseAccountIcon(account.icon);
    const id = account.accountId || account.id;
    return parseAccountIcon(id ? readAccountIconStore()[id] : "");
}

function setAccountIconLocal(accountId, value) {
    if (!accountId || typeof writeUserSettingObject !== "function") return;
    const store = readAccountIconStore();
    if (value) store[accountId] = value;
    else delete store[accountId];
    writeUserSettingObject(ACCOUNT_ICON_STORE, store);
}

// ---------- The picker in the account form ----------

let accountIconDraft = { kind: "auto", value: "" };

function getAccountIconFormValue() {
    return formatAccountIcon(accountIconDraft);
}

function setAccountIconForm(account) {
    accountIconDraft = account ? getAccountIconChoice(account) : { kind: "auto", value: "" };
    renderAccountIconPicker();
}

function setAccountIconKind(kind) {
    if (kind === "icon" && accountIconDraft.kind !== "icon") {
        accountIconDraft = { kind: "icon", value: ACCOUNT_ICON_CHOICES[0] };
    } else if (kind === "initials" && accountIconDraft.kind !== "initials") {
        // Blank initials = automatic ones from the account name.
        accountIconDraft = { kind: "auto", value: "" };
    } else if (kind === "plain") {
        accountIconDraft = { kind: "plain", value: "" };
    }
    renderAccountIconPicker();
}

function setAccountIconName(name) {
    if (!ACCOUNT_ICON_CHOICES.includes(name)) return;
    accountIconDraft = { kind: "icon", value: name };
    renderAccountIconPicker();
}

function setAccountIconInitials(text) {
    const letters = cleanAccountInitials(text);
    accountIconDraft = letters ? { kind: "initials", value: letters } : { kind: "auto", value: "" };
    renderAccountIconPreview();
}

function getAccountIconFormAccount() {
    return {
        accountName: document.getElementById("accountName")?.value || "",
        type: document.getElementById("accountType")?.value || "",
        icon: formatAccountIcon(accountIconDraft) || "auto"
    };
}

function renderAccountIconPreview() {
    const preview = document.getElementById("accountIconPreview");
    if (!preview || typeof renderBankBadge !== "function") return;
    const account = getAccountIconFormAccount();
    const name = account.accountName.trim() || "New account";
    preview.innerHTML = `${renderBankBadge(account)}
        <span class="account-icon-preview-text">
            <span class="item-title">${escapeHtml(name)}</span>
            <span class="account-meta">Preview</span>
        </span>`;
    const input = document.getElementById("accountIconInitials");
    if (input && typeof getBankBadge === "function") {
        input.placeholder = `Auto: ${getBankBadge({ accountName: account.accountName }).text}`;
    }
}

function renderAccountIconPicker() {
    const box = document.getElementById("accountIconPicker");
    if (!box) return;
    const kinds = [["initials", "Initials"], ["icon", "Icon"], ["plain", "Plain"]];
    const kind = accountIconDraft.kind === "auto" ? "initials" : accountIconDraft.kind;
    box.innerHTML = `
        <div class="segmented account-icon-kinds" role="radiogroup" aria-label="Show as">
            ${kinds.map(([key, label]) => `<button type="button" role="radio"
                aria-checked="${key === kind ? "true" : "false"}" class="${key === kind ? "on" : ""}"
                onclick="setAccountIconKind('${key}')">${label}</button>`).join("")}
        </div>
        ${kind === "initials" ? `
            <input type="text" id="accountIconInitials" maxlength="4" autocomplete="off"
                aria-label="Initials, up to 4 letters" placeholder="Auto"
                value="${escapeHtml(accountIconDraft.value)}"
                oninput="setAccountIconInitials(this.value)" />` : ""}
        ${kind === "icon" ? `
            <div class="account-icon-grid" role="radiogroup" aria-label="Icon">
                ${ACCOUNT_ICON_CHOICES.map(name => `<button type="button" role="radio"
                    aria-checked="${name === accountIconDraft.value ? "true" : "false"}"
                    aria-label="${name.replace(/-/g, " ")}"
                    class="${name === accountIconDraft.value ? "on" : ""}"
                    onclick="setAccountIconName('${name}')">${icon(name)}</button>`).join("")}
            </div>` : ""}
        <p class="form-help">${kind === "initials" ? "Up to 4 letters. Leave blank to use the bank's initials, like BPI or MB." : kind === "plain" ? "The plain icon for this kind of account." : "Pick the icon this account shows."}</p>
    `;
    renderAccountIconPreview();
}

if (typeof document !== "undefined" && document.addEventListener) {
    document.addEventListener("DOMContentLoaded", () => {
        renderAccountIconPicker();
        document.getElementById("accountName")?.addEventListener("input", renderAccountIconPreview);
        document.getElementById("accountType")?.addEventListener("change", renderAccountIconPreview);
    });
}
