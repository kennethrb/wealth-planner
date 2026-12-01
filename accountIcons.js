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

// Optional badge colours: solid fills with white marks, in the
// same bright tones as the bank badges. "bank" uses the account's
// own bank colour (BPI red, BDO blue ...) when the bank is known.
const ACCOUNT_ICON_COLORS = {
    bank: { label: "Bank colour", hex: "" },
    blue: { label: "Blue", hex: "#0a5cf5" },
    navy: { label: "Navy", hex: "#1e3a8a" },
    red: { label: "Red", hex: "#b11f24" },
    orange: { label: "Orange", hex: "#f37021" },
    green: { label: "Green", hex: "#15803d" },
    teal: { label: "Teal", hex: "#0e7490" },
    purple: { label: "Purple", hex: "#6d28d9" },
    rose: { label: "Rose", hex: "#be123c" }
};

const ACCOUNT_ICON_STORE = "accountIcons";

function readAccountIconStore() {
    const store = typeof readUserSettingObject === "function"
        ? readUserSettingObject(ACCOUNT_ICON_STORE, {})
        : {};
    return store && typeof store === "object" ? store : {};
}

// Turns a saved value ("icon:plane|teal") into { kind, value, color };
// anything unknown is automatic with no colour.
function parseAccountIcon(raw) {
    const full = String(raw || "").trim();
    const bar = full.lastIndexOf("|");
    const text = bar >= 0 ? full.slice(0, bar) : full;
    const colorName = bar >= 0 ? full.slice(bar + 1) : "";
    const color = ACCOUNT_ICON_COLORS[colorName] ? colorName : "";
    if (text === "plain") return { kind: "plain", value: "", color };
    if (text.startsWith("icon:")) {
        const name = text.slice(5);
        if (ACCOUNT_ICON_CHOICES.includes(name)) return { kind: "icon", value: name, color };
    }
    if (text.startsWith("initials:")) {
        const letters = cleanAccountInitials(text.slice(9));
        if (letters) return { kind: "initials", value: letters, color };
    }
    return { kind: "auto", value: "", color };
}

function cleanAccountInitials(text) {
    return String(text || "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 4);
}

function formatAccountIcon(choice) {
    if (!choice) return "";
    const color = ACCOUNT_ICON_COLORS[choice.color] ? choice.color : "";
    let base = "";
    if (choice.kind === "plain") base = "plain";
    else if (choice.kind === "icon") base = `icon:${choice.value}`;
    else if (choice.kind === "initials" && cleanAccountInitials(choice.value)) base = `initials:${cleanAccountInitials(choice.value)}`;
    if (!color) return base;
    return `${base || "auto"}|${color}`;
}

// The fill colour for a badge, or "" for the plain outline.
function getAccountIconColorHex(choice, account) {
    if (!choice || !ACCOUNT_ICON_COLORS[choice.color]) return "";
    if (choice.color === "bank") {
        return typeof getBankBadge === "function" ? (getBankBadge(account || {}).color || "") : "";
    }
    return ACCOUNT_ICON_COLORS[choice.color].hex;
}

// Inline style for a coloured badge: a solid fill.
function getAccountIconColorStyle(choice, account) {
    const hex = getAccountIconColorHex(choice, account);
    return hex ? ` style="--badge-tone:${hex}"` : "";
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
    const color = accountIconDraft.color || "";
    if (kind === "icon" && accountIconDraft.kind !== "icon") {
        accountIconDraft = { kind: "icon", value: ACCOUNT_ICON_CHOICES[0], color };
    } else if (kind === "initials" && accountIconDraft.kind !== "initials") {
        // Blank initials = automatic ones from the account name.
        accountIconDraft = { kind: "auto", value: "", color };
    } else if (kind === "plain") {
        accountIconDraft = { kind: "plain", value: "", color };
    }
    renderAccountIconPicker();
}

function setAccountIconName(name) {
    if (!ACCOUNT_ICON_CHOICES.includes(name)) return;
    accountIconDraft = { kind: "icon", value: name, color: accountIconDraft.color || "" };
    renderAccountIconPicker();
}

function setAccountIconInitials(text) {
    const letters = cleanAccountInitials(text);
    const color = accountIconDraft.color || "";
    accountIconDraft = letters ? { kind: "initials", value: letters, color } : { kind: "auto", value: "", color };
    renderAccountIconPreview();
}

function setAccountIconColor(name) {
    accountIconDraft = { ...accountIconDraft, color: ACCOUNT_ICON_COLORS[name] ? name : "" };
    renderAccountIconPicker();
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
        <div class="segmented segmented-fill account-icon-kinds" role="radiogroup" aria-label="Show as">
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
        <label class="account-icon-color-label">Colour</label>
        <div class="account-icon-colors" role="radiogroup" aria-label="Colour">
            <button type="button" role="radio" aria-checked="${!accountIconDraft.color ? "true" : "false"}"
                aria-label="No colour" title="No colour" class="none ${!accountIconDraft.color ? "on" : ""}"
                onclick="setAccountIconColor('')"></button>
            ${Object.entries(ACCOUNT_ICON_COLORS).map(([key, c]) => {
                const hex = key === "bank" ? getAccountIconColorHex({ color: "bank" }, getAccountIconFormAccount()) : c.hex;
                if (key === "bank" && !hex) return "";
                return `<button type="button" role="radio"
                aria-checked="${key === accountIconDraft.color ? "true" : "false"}"
                aria-label="${c.label}" title="${c.label}" class="${key === "bank" ? "bank " : ""}${key === accountIconDraft.color ? "on" : ""}"
                style="--badge-tone:${hex}" onclick="setAccountIconColor('${key}')">${key === "bank" ? "B" : ""}</button>`;
            }).join("")}
        </div>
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
