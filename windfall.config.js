// ==================== FILE: windfall.config.js ====================
//
// CONFIG.windfall: how one-off money (a bonus, 13th month pay,
// a tax refund) is spotted and split. Read by the Windfall
// opportunity (opportunityDetectors.js).
//
// A windfall is income recorded under one of `categories`, or
// with one of `keywords` in its category or details. Nothing
// new is stored: the category you pick when recording income
// is the marker, so the Sheet and Code.gs stay as they are.

const WindfallConfig = {

    // Offered as one-tap choices when recording income.
    categories: ["Bonus", "13th Month Pay", "Tax Refund"],

    // Matched case-insensitively against category and details.
    keywords: ["bonus", "13th month", "tax refund", "windfall"],

    // Income this many days old or newer gets a split card.
    lookbackDays: 30,

    // Smaller amounts are left to the normal spare-cash advice.
    minimumAmount: 1000,

    // Any gap in the emergency reserve is filled first, then the
    // rest is split by these weights (they must add up to 1).
    // goalWeight 0.40 is set by CONFIGURATION_STANDARD; the
    // other three are the agreed suggestion (2026-11-30). A share
    // with nowhere to go (no debt, no goal to fund) moves to
    // investing, the same rule as the spare cash split.
    fillReserveFirst: true,
    goalWeight: 0.40,
    debtWeight: 0.20,
    investWeight: 0.30,
    personalWeight: 0.10
};
