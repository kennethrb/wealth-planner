/* ===================================================
    DEMO DATA ("golden" dataset for screenshots and demos)
   ===================================================

   Fills the TEST spreadsheet with one realistic, fictional
   professional so every card, opportunity and advisor answer has
   something good to show. It NEVER writes to the PERSONAL
   spreadsheet: see demoOpenTestSpreadsheet_ below.

   The person: Miguel Reyes (fictional), 32, operations manager
   in BGC, Taguig. Takes home ₱60,000 on the 15th and on the last
   day of the month (₱120,000 a month). Rents a condo, pays a car
   loan, carries a balance on one of two credit cards, sends
   ₱5,000 a month to his parents, saves for a Japan trip, a laptop
   and a condo down payment, and invests in Pag-IBIG MP2 and an
   index fund.

   Every date is counted back from the day you run it (twelve
   months of history up to today, so the 1Y net worth chart is
   full), so the demo never looks stale. Run it again before each
   demo or screenshot session.

   Bill watch has a story too: Meralco jumps last month (a change
   alert), Netflix raised its price (a fixed bill that changed),
   and PLDT Fibr is paid every month but isn't on the bills list
   yet (a forgotten bill: "Add it?"). Accounts have coloured
   badges.

   HOW TO USE
   1. Once on each phone or computer: in the app, turn on Use test
      data (Profile & Settings), then tap "Load demo profile".
   2. In the Apps Script editor, pick a function in the dropdown
      next to "Debug" and press Run:
        resetDemoData                 the main story: emergency fund
                                      full, pay off a card, invest,
                                      finish a goal
        resetDemoDataWithBonus        same, plus 13th month pay that
                                      arrived 3 days ago (the
                                      Windfall card)
        resetDemoDataBuildingReserve  the emergency fund is still
                                      being built (the Protection
                                      Gap card)
   3. Refresh the app.

   This file is added NEXT TO Code.gs (its own file in Apps
   Script) and changes nothing the web app does. Its names all
   start with WP_DEMO_ / demo, so they can't clash with Code.gs.

   Account IDs below are fixed on purpose: the app's "Load demo
   profile" button (demoProfile.js) uses them for account jobs,
   card interest rates and card last 4 digits. Keep both files in
   step if you rename one.
=================================================== */

var WP_DEMO_STORIES = {
  GROWING: "GROWING",
  BONUS: "BONUS",
  BUILDING: "BUILDING"
};

// Tabs this file writes, with the columns it fills. A tab that is
// missing is created; a column that is missing is added at the
// right. Existing columns are never moved or renamed.
var WP_DEMO_TAB_HEADERS = {
  Accounts: [
    "Account ID", "Account Name", "Type", "Asset Class",
    "Opening Balance", "Active", "Net Worth Type",
    "Last Reconciled Date", "Last Reconciled Balance",
    "Protected", "Minimum Balance", "Icon",
    // How each debt gets paid (blank on assets).
    "Debt Kind", "Statement Day", "Due Day", "Pay Plan",
    "Payment Amount", "Minimum Percent", "Pay From Account ID",
    "Due Date", "Split Interest", "Last Statement Date",
    "Last Statement Amount", "Interest Rate", "Rate Per"
  ],
  Categories: [
    "Category ID", "Budget Type", "Group", "Category Name",
    "Preferred Funding Source", "Preferred Funding Source ID"
  ],
  Goals: [
    "Goal ID", "Goal", "Target", "Current", "Monthly Contribution",
    "Goal Mode", "Protection Role", "Goal Account ID", "Status",
    "Graduated Date", "Archived Date"
  ],
  RecurringBills: [
    "Bill ID", "Bill Name", "Commitment Type", "Budget Type",
    "Budget Position", "Amount Type", "Default Amount", "Due Day",
    "Account", "Account ID", "Transfer To Account",
    "Transfer To Account ID", "Active", "Billed Amount", "Billed Due Date"
  ],
  Transactions: [
    "Transaction ID", "Date", "Amount", "Details", "Account",
    "Budget Type", "Budget Position", "Transfer To Account",
    "Recurring Bill ID", "Account ID", "Transfer To Account ID"
  ]
};

// Columns kept as plain text so Sheets never turns them into
// numbers or dates.
var WP_DEMO_TEXT_COLUMNS = [
  "Account ID", "Category ID", "Goal ID", "Bill ID",
  "Transaction ID", "Goal Account ID", "Preferred Funding Source ID",
  "Recurring Bill ID", "Transfer To Account ID", "Pay From Account ID",
  "Due Date", "Last Statement Date", "Billed Due Date",
  "Recommendation ID", "Plan ID", "Financial Month",
  "Alternatives", "Execution Steps", "Baseline Snapshot",
  "Outcome Snapshot", "Outcome Metric", "Recommendation Type"
];

/* ---------- Entry points (Run these) ---------- */

function resetDemoData() {
  return demoReset_(WP_DEMO_STORIES.GROWING);
}

function resetDemoDataWithBonus() {
  return demoReset_(WP_DEMO_STORIES.BONUS);
}

function resetDemoDataBuildingReserve() {
  return demoReset_(WP_DEMO_STORIES.BUILDING);
}

/* ---------- Safety: Test spreadsheet only ---------- */

function demoOpenTestSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const testId = String(props.getProperty("TEST_SPREADSHEET_ID") || "").trim();
  const personalId = String(props.getProperty("PERSONAL_SPREADSHEET_ID") || "").trim();

  if (!testId) {
    throw new Error(
      "Stopped: the Script Property TEST_SPREADSHEET_ID is missing, " +
      "so there is no Test sheet to fill. Nothing was changed."
    );
  }
  if (personalId && testId === personalId) {
    throw new Error(
      "Stopped: TEST_SPREADSHEET_ID is the same sheet as " +
      "PERSONAL_SPREADSHEET_ID. Demo data would overwrite your real " +
      "data, so nothing was changed. Point TEST_SPREADSHEET_ID at a " +
      "separate sheet."
    );
  }

  const spreadsheet = SpreadsheetApp.openById(testId);

  // Second lock: never trust the ID alone.
  if (personalId && spreadsheet.getId() === personalId) {
    throw new Error("Stopped: that is the Personal sheet. Nothing was changed.");
  }

  return spreadsheet;
}

/* ---------- Writing ---------- */

function demoReset_(story) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const spreadsheet = demoOpenTestSpreadsheet_();
    const data = demoBuildDataset_(new Date(), story);

    Object.keys(WP_DEMO_TAB_HEADERS).forEach(tab => {
      demoWriteTab_(spreadsheet, tab, WP_DEMO_TAB_HEADERS[tab], data[tab]);
    });

    // Advisor history and past monthly plans use the headers
    // Code.gs already defines, so the app reads them as its own.
    demoWriteTab_(spreadsheet, "AdvisorMemory", demoHeaders_("AdvisorMemory"), data.AdvisorMemory);
    demoWriteTab_(spreadsheet, "MonthlyPlans", demoHeaders_("MonthlyPlans"), data.MonthlyPlans);

    SpreadsheetApp.flush();

    const summary =
      "Demo data ready (" + story + ") in \"" + spreadsheet.getName() + "\": " +
      data.Accounts.length + " accounts, " +
      data.Transactions.length + " activities, " +
      data.Goals.length + " goals, " +
      data.RecurringBills.length + " bills. " +
      "Open the app in Test data and refresh.";
    Logger.log(summary);
    return summary;
  } finally {
    lock.releaseLock();
  }
}

// Code.gs's own headers when it has them; this copy otherwise
// (an older Code.gs), so the reset still works.
function demoHeaders_(tab) {
  if (tab === "AdvisorMemory") {
    return typeof ADVISOR_MEMORY_HEADERS !== "undefined" ? ADVISOR_MEMORY_HEADERS : [
      "Recommendation ID", "Created Date", "Recommendation", "Confidence",
      "Status", "Outcome", "Recommendation Type", "Reason", "Priority Rank",
      "Status Date", "Completed Via", "Baseline Snapshot", "Outcome Metric",
      "Outcome Snapshot", "Measured Date", "Metric Change", "Wealth Impact",
      "Outcome Result"
    ];
  }
  return typeof MONTHLY_PLAN_HEADERS !== "undefined" ? MONTHLY_PLAN_HEADERS : [
    "Plan ID", "Created Date", "Financial Month", "Financial Year",
    "Primary Action", "Secondary Action", "Wealth Impact", "Advisor Reason",
    "Status", "Confidence", "Risk", "Wealth Impact Narrative", "Alternatives",
    "Execution Steps", "Completed Steps", "Total Steps"
  ];
}

// Clears every row under the header and writes the new rows by
// column name, so the tab's own column order is kept.
function demoWriteTab_(spreadsheet, tabName, headers, rows) {
  let sheet = spreadsheet.getSheetByName(tabName);
  if (!sheet) sheet = spreadsheet.insertSheet(tabName);

  const lastColumn = sheet.getLastColumn();
  const existing = lastColumn > 0
    ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map(h => String(h).trim())
    : [];
  const used = existing.filter(Boolean).length ? existing : [];
  const missing = headers.filter(h => used.indexOf(h) === -1);
  const allHeaders = used.concat(missing);

  if (missing.length) {
    sheet.getRange(1, used.length + 1, 1, missing.length)
      .setValues([missing])
      .setFontWeight("bold");
    sheet.setFrozenRows(1);
  }

  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, Math.max(1, sheet.getLastColumn())).clearContent();
  }

  if (!rows || !rows.length) return;

  const width = allHeaders.length;

  allHeaders.forEach((header, index) => {
    if (WP_DEMO_TEXT_COLUMNS.indexOf(header) !== -1) {
      sheet.getRange(2, index + 1, rows.length, 1).setNumberFormat("@");
    }
  });

  const values = rows.map(row =>
    allHeaders.map(header =>
      row[header] === undefined || row[header] === null ? "" : row[header]
    )
  );

  sheet.getRange(2, 1, values.length, width).setValues(values);
}

/* ===================================================
    THE STORY (pure JavaScript, no Sheets calls, so the
    automated tests can run it too: tests/demo-data.test.js)
=================================================== */

var WP_DEMO_ACCOUNT = {
  BPI: "ACC_DEMO_BPI",
  GCASH: "ACC_DEMO_GCASH",
  CASH: "ACC_DEMO_CASH",
  EMERGENCY: "ACC_DEMO_EF",
  TRAVEL: "ACC_DEMO_TRAVEL",
  MP2: "ACC_DEMO_MP2",
  INDEX: "ACC_DEMO_INDEX",
  BDO: "ACC_DEMO_BDO",
  METRO: "ACC_DEMO_METRO",
  CAR: "ACC_DEMO_CAR",
  TITA: "ACC_DEMO_TITA"
};

// Small, repeatable random numbers: the same story every reset.
function demoRandom_(seed) {
  let state = seed >>> 0;
  return function () {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function demoPad_(n) {
  return (n < 10 ? "0" : "") + n;
}

function demoDateText_(date) {
  return date.getFullYear() + "-" + demoPad_(date.getMonth() + 1) + "-" + demoPad_(date.getDate());
}

function demoRound_(value) {
  return Math.round(value * 100) / 100;
}

function demoLastDay_(year, month) {
  return new Date(year, month + 1, 0).getDate();
}

// Months of history, ending this month (12 = a full year for the
// 1Y net worth chart).
var WP_DEMO_MONTHS = 12;

// Builds every row for every tab. `today` is a Date; `story` one
// of WP_DEMO_STORIES. Returns { Accounts, Categories, Goals,
// RecurringBills, Transactions, AdvisorMemory, MonthlyPlans },
// each a list of objects keyed by column name.
function demoBuildDataset_(today, story) {
  story = WP_DEMO_STORIES[story] ? story : WP_DEMO_STORIES.GROWING;

  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const firstMonth = new Date(todayStart.getFullYear(), todayStart.getMonth() - (WP_DEMO_MONTHS - 1), 1);
  // The last six months use the same random numbers as the
  // six-month demo before, so their shops and amounts stay the
  // same; the older months get their own.
  let random = demoRandom_(20261129);
  const pick = list => list[Math.floor(random() * list.length)];
  const between = (low, high) => demoRound_(low + random() * (high - low));
  const A = WP_DEMO_ACCOUNT;

  /* ----- Accounts ----- */
  // icon: the badge (accountIcons.js). "auto|bank" = the bank's
  // initials in its own colour; "icon:<name>|<colour>" = a line icon.
  const accountDefs = [
    { id: A.BPI, name: "BPI Payroll", cls: "Checking", nw: "Asset", icon: "auto|bank" },
    { id: A.GCASH, name: "GCash", cls: "Cash", nw: "Asset", icon: "auto|bank" },
    { id: A.CASH, name: "Cash Wallet", cls: "Cash", nw: "Asset", icon: "icon:wallet|green" },
    { id: A.EMERGENCY, name: "UnionBank Emergency Fund", cls: "Savings", nw: "Asset", protected: true, icon: "icon:shield|orange" },
    { id: A.TRAVEL, name: "CIMB Travel Fund", cls: "Savings", nw: "Asset", protected: true, icon: "icon:plane|purple" },
    { id: A.MP2, name: "Pag-IBIG MP2", cls: "Investment", nw: "Asset", icon: "auto|bank" },
    { id: A.INDEX, name: "COL Index Fund", cls: "Investment", nw: "Asset", icon: "icon:trending-up|teal" },
    { id: A.BDO, name: "BDO Visa Platinum", cls: "Credit Card", nw: "Liability", icon: "auto|bank" },
    { id: A.METRO, name: "Metrobank Mastercard", cls: "Credit Card", nw: "Liability", icon: "auto|bank" },
    { id: A.CAR, name: "Car Loan · Vios", cls: "Car Loan", nw: "Liability", icon: "icon:car|rose" },
    { id: A.TITA, name: "Loan from Tita Rosa", cls: "Other Debt", nw: "Liability", icon: "icon:hand-coins|orange" }
  ];

  /* ----- How each debt gets paid ----- */
  // BDO: a card with a statement on the 3rd, due the 25th, paid a
  // fixed ₱9,500 a month (it carries a balance). Car loan: a
  // monthly payment linked to its bill. Tita Rosa: a one-time
  // debt paid back in one go. Metrobank is left NOT set up, so
  // Home shows "Set up your debts" for it.
  const titaDue = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() + 40);
  const debtSetup = {};
  debtSetup[A.BDO] = { kind: "CARD", statementDay: 3, dueDay: 25, plan: "FIXED", payment: 9500, from: A.BPI, rate: 3, per: "month" };
  debtSetup[A.CAR] = { kind: "LOAN", dueDay: 8, plan: "FIXED", payment: 14850, from: A.BPI, rate: 7.5, per: "year" };
  debtSetup[A.TITA] = { kind: "ONE_TIME", dueDate: demoDateText_(titaDue), plan: "FIXED", payment: 0, from: A.BPI };
  const accountName = {};
  accountDefs.forEach(def => { accountName[def.id] = def.name; });

  /* ----- Recurring bills ----- */
  // PLDT Fibr (RB003 before) is left off on purpose: it is paid
  // every month below, so Bill watch finds it as a forgotten bill.
  const bills = [
    { id: "RB001", name: "Condo Rent", type: "BILL", budget: "Expense", position: "Rent", amountType: "Fixed", amount: 22000, day: 5, account: A.BPI },
    { id: "RB002", name: "Car Loan", type: "DEBT", budget: "Debt", position: "Car Loan", amountType: "Fixed", amount: 14850, day: 8, account: A.BPI, to: A.CAR },
    { id: "RB004", name: "Globe Postpaid", type: "BILL", budget: "Expense", position: "Mobile", amountType: "Fixed", amount: 1299, day: 18, account: A.BPI },
    { id: "RB005", name: "Meralco", type: "BILL", budget: "Expense", position: "Electricity", amountType: "Variable", amount: 3200, day: 22, account: A.BPI },
    { id: "RB006", name: "Life Insurance", type: "BILL", budget: "Expense", position: "Insurance", amountType: "Fixed", amount: 3500, day: 2, account: A.BPI },
    { id: "RB007", name: "Netflix", type: "BILL", budget: "Expense", position: "Subscriptions", amountType: "Fixed", amount: 549, day: 10, account: A.BDO },
    { id: "RB008", name: "Spotify", type: "BILL", budget: "Expense", position: "Subscriptions", amountType: "Fixed", amount: 279, day: 14, account: A.BDO },
    { id: "RB010", name: "Allowance for Mama and Papa", type: "BILL", budget: "Expense", position: "Family Support", amountType: "Fixed", amount: 5000, day: 16, account: A.BPI },
    { id: "RB009", name: "Groceries", type: "LIFESTYLE", budget: "Expense", position: "Groceries", amountType: "Variable", amount: 12000, day: 20, account: A.BPI },
    // The BDO card's own payment bill: the amount comes from each
    // statement. Its payments are added with the cards below.
    { id: "RB011", name: "BDO Visa payment", type: "DEBT", budget: "Debt", position: "Credit Card", amountType: "Statement", amount: 9500, day: 25, account: A.BPI, to: A.BDO, manual: true },
    // Tita Rosa's loan: everything owed, on one date.
    { id: "RB012", name: "Loan from Tita Rosa payment", type: "DEBT", budget: "Debt", position: "Other Debt", amountType: "Fixed", amount: 15000, day: titaDue.getDate(), account: A.BPI, to: A.TITA, manual: true },
    // A cash need: held before payday like a bill, less what you
    // already spent on tolls and parking.
    { id: "RB013", name: "Tolls and parking cash", type: "CASH_REQUIREMENT", budget: "Expense", position: "Parking & Tolls", amountType: "Fixed", amount: 1500, day: 28, account: A.CASH }
  ];

  /* ----- Categories ----- */
  const categoryDefs = [
    ["Income", "Salary", "Salary", A.BPI],
    ["Income", "Windfall", "Bonus", A.BPI],
    ["Income", "Windfall", "13th Month Pay", A.BPI],
    ["Income", "Side Income", "Freelance", A.BPI],
    ["Expense", "Housing", "Rent", A.BPI],
    ["Expense", "Utilities", "Electricity", A.BPI],
    ["Expense", "Utilities", "Internet", A.BPI],
    ["Expense", "Utilities", "Mobile", A.BPI],
    ["Expense", "Protection", "Insurance", A.BPI],
    ["Expense", "Food", "Groceries", A.BDO],
    ["Expense", "Food", "Dining Out", A.BDO],
    ["Expense", "Food", "Coffee", A.GCASH],
    ["Expense", "Food", "Food Delivery", A.GCASH],
    ["Expense", "Transport", "Grab Rides", A.GCASH],
    ["Expense", "Transport", "Fuel", A.METRO],
    ["Expense", "Transport", "Parking & Tolls", A.CASH],
    ["Expense", "Transport", "Car Upkeep", A.BPI],
    ["Expense", "Lifestyle", "Shopping", A.BDO],
    ["Expense", "Lifestyle", "Entertainment", A.BDO],
    ["Expense", "Lifestyle", "Travel", A.BPI],
    ["Expense", "Lifestyle", "Subscriptions", A.BDO],
    ["Expense", "Health", "Health & Pharmacy", A.BPI],
    ["Expense", "Lifestyle", "Personal Care", A.CASH],
    ["Expense", "Family", "Family Support", A.BPI],
    ["Expense", "Lifestyle", "Gifts", A.BDO],
    ["Savings", "Savings", "UnionBank Emergency Fund", A.BPI],
    ["Savings", "Savings", "CIMB Travel Fund", A.BPI],
    ["Savings", "Investments", "Pag-IBIG MP2", A.BPI],
    ["Savings", "Investments", "COL Index Fund", A.BPI],
    ["Debt", "Debt", "Car Loan", A.BPI],
    ["Debt", "Debt", "Credit Card", A.BPI],
    ["Debt", "Debt", "Other Debt", A.BPI],
    ["Expense", "Debt", "Interest and Fees", A.BPI]
  ];
  const Categories = categoryDefs.map((def, index) => ({
    "Category ID": "CAT_DEMO_" + demoPad_(index + 1),
    "Budget Type": def[0],
    "Group": def[1],
    "Category Name": def[2],
    "Preferred Funding Source": accountName[def[3]],
    "Preferred Funding Source ID": def[3]
  }));

  /* ----- Activity ----- */
  const tx = [];
  let order = 0;
  function add(date, amount, details, type, position, accountId, toId, billId) {
    if (date > todayStart || date < firstMonth) return;
    tx.push({
      date: date,
      order: order++,
      amount: demoRound_(amount),
      details: details,
      type: type,
      position: position || "",
      accountId: accountId || "",
      toId: toId || "",
      billId: billId || ""
    });
  }

  const merchants = {
    groceries: ["SM Supermarket", "S&R Membership Shopping", "Landers Superstore", "Rustan's Fresh", "Puregold"],
    dining: ["Manam", "Wildflour Café", "Army Navy", "Mang Inasal", "Jollibee", "Ooma", "Yabu", "Din Tai Fung", "Sambo Kojin"],
    coffee: ["Starbucks", "Tim Hortons", "Bo's Coffee", "Kumori"],
    delivery: ["GrabFood", "foodpanda"],
    shopping: ["Uniqlo", "Shopee", "Lazada", "Power Mac Center", "Decathlon", "Fully Booked"],
    fuel: ["Petron", "Shell"],
    fun: ["Ayala Malls Cinemas", "Steam", "Bowling at Bonifacio High Street"],
    care: ["Bench Fix Salon", "Barber's Lounge"],
    health: ["Mercury Drug", "Watsons"]
  };

  const months = [];
  for (let m = 0; m < WP_DEMO_MONTHS; m++) {
    months.push(new Date(firstMonth.getFullYear(), firstMonth.getMonth() + m, 1));
  }

  // The emergency fund is finished two months before today in
  // the main stories, so recent paydays go to the trip instead.
  const reserveDoneMonth = story === WP_DEMO_STORIES.BUILDING ? 99 : WP_DEMO_MONTHS - 2;

  months.forEach((monthStart, monthIndex) => {
    if (monthIndex === WP_DEMO_MONTHS - 6) random = demoRandom_(20261130);
    const y = monthStart.getFullYear();
    const mo = monthStart.getMonth();
    const last = demoLastDay_(y, mo);
    const day = d => new Date(y, mo, Math.min(d, last));

    // Pay: ₱60,000 on the 15th and on the last day (₱120,000 a month).
    add(day(15), 60000, "Payroll credit", "Income", "Salary", A.BPI);
    add(day(last), 60000, "Payroll credit", "Income", "Salary", A.BPI);

    // Mid-year bonus, once, five months ago (older than the
    // windfall window, so it is history, not a card).
    if (monthIndex === WP_DEMO_MONTHS - 5) {
      add(day(16), 30000, "Mid-year bonus", "Income", "Bonus", A.BPI);
      add(day(17), 25000, "Mid-year bonus to index fund", "Savings", "COL Index Fund", A.BPI, A.INDEX);
    }

    // A small freelance job now and then.
    if ([2, 5, WP_DEMO_MONTHS - 4, WP_DEMO_MONTHS - 2].indexOf(monthIndex) !== -1) {
      add(day(21), 8500, "Freelance · process consulting", "Income", "Freelance", A.BPI);
    }

    // Bills on their due days.
    bills.forEach(bill => {
      if (bill.type === "LIFESTYLE" || bill.type === "CASH_REQUIREMENT" || bill.manual) return;
      let amount = bill.amount;
      if (bill.id === "RB005") amount = between(2780, 3640);
      add(day(bill.day), amount, bill.name, bill.budget, bill.position, bill.account, bill.to, bill.id);
    });

    // Paying yourself first on payday.
    if (monthIndex < reserveDoneMonth) {
      add(day(15), 7500, "Payday transfer to emergency fund", "Savings", "UnionBank Emergency Fund", A.BPI, A.EMERGENCY);
      add(day(last), 7500, "Payday transfer to emergency fund", "Savings", "UnionBank Emergency Fund", A.BPI, A.EMERGENCY);
      add(day(15), 6000, "Japan trip savings", "Savings", "CIMB Travel Fund", A.BPI, A.TRAVEL);
    } else {
      add(day(15), 6000, "Japan trip savings", "Savings", "CIMB Travel Fund", A.BPI, A.TRAVEL);
      add(day(last), 6000, "Japan trip savings", "Savings", "CIMB Travel Fund", A.BPI, A.TRAVEL);
    }
    add(day(16), 5000, "MP2 monthly savings", "Savings", "Pag-IBIG MP2", A.BPI, A.MP2);
    add(day(last), 3000, "Index fund top-up", "Savings", "COL Index Fund", A.BPI, A.INDEX);

    // PLDT Fibr: paid every month, same amount, not a bill yet.
    add(day(12), 1899, "PLDT Fibr", "Expense", "Internet", A.BPI);


    // Cards. BDO carries a balance and gets ₱9,500 a month (a
    // debt payment). Metrobank is only for fuel and is cleared in
    // full each month, which is just moving money (a transfer).
    add(day(25), 9500, "BDO Visa payment", "Debt", "Credit Card", A.BPI, A.BDO, "RB011");
    add(day(27), 0, "Metrobank card payment", "Transfer", "", A.BPI, A.METRO);

    // E-wallet and cash top-ups.
    [1, 16].forEach(d => add(day(d), 2000, "Cash in to GCash", "Transfer", "", A.BPI, A.GCASH));
    add(day(6), 1200, "ATM withdrawal", "Transfer", "", A.BPI, A.CASH);

    // Everyday spending.
    [4, 11, 19, 27].forEach(d => {
      add(day(d), between(2200, 3600), pick(merchants.groceries), "Expense", "Groceries", A.BPI);
    });
    // Someone still building the reserve eats out less.
    const diningDays = story === WP_DEMO_STORIES.BUILDING ? [2, 13, 21, 28] : [2, 9, 13, 21, 24, 28];
    diningDays.forEach((d, i) => {
      add(day(d), between(380, 1650), pick(merchants.dining), "Expense", "Dining Out", i % 3 === 2 ? A.BPI : A.BDO);
    });
    [3, 8, 12, 17, 22, 26].forEach(d => {
      add(day(d), between(165, 290), pick(merchants.coffee), "Expense", "Coffee", A.GCASH);
    });
    [7, 23].forEach(d => {
      add(day(d), between(420, 690), pick(merchants.delivery), "Expense", "Food Delivery", A.GCASH);
    });
    [5, 10, 14, 18, 25, 29].forEach(d => {
      add(day(d), between(180, 360), "Grab", "Expense", "Grab Rides", A.GCASH);
    });
    [7, 21].forEach(d => {
      add(day(d), between(2350, 2850), pick(merchants.fuel), "Expense", "Fuel", A.METRO);
    });
    [5, 12, 19, 26].forEach(d => {
      add(day(d), between(60, 300), pick(["Parking · Uptown Mall", "Parking · High Street", "NLEX toll", "Palengke"]), "Expense", "Parking & Tolls", A.CASH);
    });
    add(day(9), between(1500, 3900), pick(merchants.shopping), "Expense", "Shopping", A.BDO);
    if (story !== WP_DEMO_STORIES.BUILDING) {
      if (monthIndex % 2 === 0) add(day(23), between(800, 2200), pick(merchants.shopping), "Expense", "Shopping", A.BDO);
      add(day(14), between(450, 1200), pick(merchants.fun), "Expense", "Entertainment", A.BDO);
    }
    add(day(11), between(250, 1400), pick(merchants.health), "Expense", "Health & Pharmacy", A.BPI);
    add(day(20), between(350, 700), pick(merchants.care), "Expense", "Personal Care", A.CASH);
    if (monthIndex === WP_DEMO_MONTHS - 3) add(day(12), 3850, "Birthday gift for Ate Joy", "Expense", "Gifts", A.BDO);

    // Bigger one-off spending earlier in the year: real life, and
    // it keeps the payroll account believable over twelve months.
    if (monthIndex === 1) add(day(10), 18600, "LTO registration and car insurance", "Expense", "Car Upkeep", A.BPI);
    if (monthIndex === 3) add(day(2), 28500, "Holy Week trip · Siargao", "Expense", "Travel", A.BPI);
  });

  // 13th month pay three days ago (BONUS story).
  if (story === WP_DEMO_STORIES.BONUS) {
    const paid = new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - 3);
    add(paid, 120000, "13th month pay", "Income", "13th Month Pay", A.BPI);
  }

  tx.sort((a, b) => (a.date - b.date) || (a.order - b.order));

  // Bill watch: Meralco jumps on the latest bill (about 36% over
  // the 3-month average), and Netflix's latest charge is the new
  // price, so the app shows a change alert and a price change.
  const billPayments = id => tx.filter(item => item.billId === id);
  const meralco = billPayments("RB005");
  [2960, 3080, 4380].slice(-meralco.length).forEach((amount, i, list) => {
    meralco[meralco.length - list.length + i].amount = amount;
  });
  const netflix = billPayments("RB007");
  if (netflix.length) netflix[netflix.length - 1].amount = 619;

  // Metrobank: each payment clears what was charged before it.
  let metroOwed = 0;
  tx.forEach(item => {
    if (item.accountId === A.METRO && item.type === "Expense") metroOwed += item.amount;
    if (item.toId === A.METRO && item.type === "Transfer") {
      item.amount = demoRound_(metroOwed);
      metroOwed = 0;
    }
  });
  const transactions = tx.filter(item => item.amount > 0);

  /* ----- Balances today, then opening balances -----
     The opening balance of each account is worked out from where
     it should be TODAY, so the cards look the same whatever day
     the demo is reset. */
  const reserveTarget = {
    GROWING: 460000,
    BONUS: 460000,
    BUILDING: 268400
  }[story];

  // Bills still to pay before the next payday come out of
  // everyday cash; the payroll account holds them on top of the
  // spare cash, so spare cash stays about the same every day.
  const nextPayday = todayStart.getDate() < 15
    ? new Date(todayStart.getFullYear(), todayStart.getMonth(), 15)
    : todayStart.getDate() < demoLastDay_(todayStart.getFullYear(), todayStart.getMonth())
      ? new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 0)
      : new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 15);
  let billsBeforePayday = 0;
  bills.forEach(bill => {
    if (bill.type !== "BILL" && bill.type !== "DEBT" && bill.type !== "CASH_REQUIREMENT") return;
    if (bill.id === "RB012") return;
    [0, 1].forEach(offset => {
      const year = todayStart.getFullYear();
      const month = todayStart.getMonth() + offset;
      const due = new Date(year, month, Math.min(bill.day, demoLastDay_(year, month)));
      if (due > todayStart && due < nextPayday) billsBeforePayday += bill.amount;
    });
  });

  const target = {};
  target[A.BPI] = demoRound_(
    72180.35 + billsBeforePayday +
    (story === WP_DEMO_STORIES.BONUS ? 120000 : 0) +
    // Someone still building the reserve keeps more in the
    // payroll account between paydays.
    (story === WP_DEMO_STORIES.BUILDING ? 32000 : 0)
  );
  target[A.GCASH] = 2374.5;
  target[A.CASH] = 2840;
  target[A.EMERGENCY] = reserveTarget;
  target[A.TRAVEL] = 134500;
  target[A.MP2] = 96000;
  target[A.INDEX] = 148750.8;
  target[A.BDO] = 18437.6;
  target[A.CAR] = 486300;
  target[A.TITA] = 15000;

  const flow = {};
  accountDefs.forEach(def => { flow[def.id] = 0; });
  const isLiability = id => accountDefs.some(def => def.id === id && def.nw === "Liability");
  function move(id, amount) {
    if (!id || flow[id] === undefined) return;
    flow[id] += isLiability(id) ? -amount : amount;
  }
  transactions.forEach(item => {
    if (item.type === "Income") move(item.accountId, item.amount);
    if (item.type === "Expense") move(item.accountId, -item.amount);
    if (item.type === "Transfer" || item.type === "Savings" || item.type === "Debt") {
      move(item.accountId, -item.amount);
      move(item.toId, item.amount);
    }
  });

  const Accounts = accountDefs.map(def => {
    let opening;
    if (def.id === A.METRO) {
      opening = 0;
    } else {
      opening = demoRound_(target[def.id] - flow[def.id]);
    }
    return {
      "Account ID": def.id,
      "Account Name": def.name,
      "Type": def.cls,
      "Asset Class": def.cls,
      "Opening Balance": opening,
      "Active": "Yes",
      "Net Worth Type": def.nw,
      "Last Reconciled Date": "",
      "Last Reconciled Balance": "",
      "Protected": def.protected ? true : false,
      "Minimum Balance": def.id === A.BPI ? 2000 : 0,
      "Icon": def.icon || "",
      "Debt Kind": debtSetup[def.id] ? debtSetup[def.id].kind : "",
      "Statement Day": debtSetup[def.id] && debtSetup[def.id].statementDay || "",
      "Due Day": debtSetup[def.id] && debtSetup[def.id].dueDay || "",
      "Pay Plan": debtSetup[def.id] ? debtSetup[def.id].plan : "",
      "Payment Amount": debtSetup[def.id] && debtSetup[def.id].payment || "",
      "Minimum Percent": "",
      "Pay From Account ID": debtSetup[def.id] ? debtSetup[def.id].from : "",
      "Due Date": debtSetup[def.id] && debtSetup[def.id].dueDate || "",
      "Split Interest": false,
      "Last Statement Date": "",
      "Last Statement Amount": "",
      "Interest Rate": debtSetup[def.id] && debtSetup[def.id].rate || "",
      "Rate Per": debtSetup[def.id] && debtSetup[def.id].per || ""
    };
  });

  const Transactions = transactions.map((item, index) => ({
    "Transaction ID": "TX_DEMO_" + String(index + 1).padStart(4, "0"),
    "Date": demoDateText_(item.date),
    "Amount": item.amount,
    "Details": item.details,
    "Account": accountName[item.accountId] || "",
    "Budget Type": item.type,
    "Budget Position": item.position,
    "Transfer To Account": accountName[item.toId] || "",
    "Recurring Bill ID": item.billId,
    "Account ID": item.accountId,
    "Transfer To Account ID": item.toId
  }));

  const RecurringBills = bills.map(bill => ({
    "Bill ID": bill.id,
    "Bill Name": bill.name,
    "Commitment Type": bill.type,
    "Budget Type": bill.budget,
    "Budget Position": bill.position,
    "Amount Type": bill.amountType,
    "Default Amount": bill.amount,
    "Due Day": bill.day,
    "Account": accountName[bill.account] || "",
    "Account ID": bill.account,
    "Transfer To Account": accountName[bill.to] || "",
    "Transfer To Account ID": bill.to || "",
    "Active": true,
    "Billed Amount": "",
    "Billed Due Date": ""
  }));

  /* ----- Goals ----- */
  const Goals = [
    {
      "Goal ID": "GOAL_DEMO_EF",
      "Goal": "Emergency Fund",
      "Target": 450000,
      "Current": 0,
      "Monthly Contribution": story === WP_DEMO_STORIES.BUILDING ? 15000 : 0,
      "Goal Mode": "PROTECTED",
      "Protection Role": "EMERGENCY",
      "Goal Account ID": A.EMERGENCY,
      "Status": "ACTIVE"
    },
    {
      "Goal ID": "GOAL_DEMO_JAPAN",
      "Goal": "Japan Trip",
      "Target": 150000,
      "Current": 0,
      "Monthly Contribution": story === WP_DEMO_STORIES.BUILDING ? 6000 : 12000,
      "Goal Mode": "PROTECTED",
      "Protection Role": "OPTIONAL",
      "Goal Account ID": A.TRAVEL,
      "Status": "ACTIVE"
    },
    {
      "Goal ID": "GOAL_DEMO_LAPTOP",
      "Goal": "New Laptop",
      "Target": 95000,
      "Current": 26000,
      "Monthly Contribution": 5000,
      "Goal Mode": "VIRTUAL",
      "Protection Role": "OPTIONAL",
      "Goal Account ID": "",
      "Status": "ACTIVE"
    },
    {
      // A payoff goal: paid by the Car Loan bill, so no monthly
      // contribution of its own.
      "Goal ID": "GOAL_DEMO_VIOS",
      "Goal": "Pay off the Vios",
      "Target": 650000,
      "Current": 0,
      "Monthly Contribution": 0,
      "Goal Mode": "PROTECTED",
      "Protection Role": "OPTIONAL",
      "Goal Account ID": A.CAR,
      "Status": "ACTIVE"
    },
    {
      "Goal ID": "GOAL_DEMO_CONDO",
      "Goal": "Condo Down Payment",
      "Target": 1200000,
      "Current": 210000,
      "Monthly Contribution": 10000,
      "Goal Mode": "VIRTUAL",
      "Protection Role": "OPTIONAL",
      "Goal Account ID": "",
      "Status": "ACTIVE"
    }
  ];

  return {
    Accounts: Accounts,
    Categories: Categories,
    Goals: Goals,
    RecurringBills: RecurringBills,
    Transactions: Transactions,
    AdvisorMemory: demoAdvisorHistory_(todayStart, story),
    MonthlyPlans: demoPastPlans_(todayStart)
  };
}

// A few past recommendations, acted on and measured, so the
// advisor's track record has something to show.
function demoAdvisorHistory_(todayStart, story) {
  const daysAgo = n => new Date(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate() - n);
  const iso = date => date.toISOString();

  function snapshot(date, netWorth, extra) {
    const base = {
      capturedAt: iso(date),
      netWorth: netWorth,
      liquidCash: 74000,
      protectionGap: 0,
      goalSavings: 520000,
      investedAssets: 190000,
      totalDebt: 560000
    };
    Object.keys(extra || {}).forEach(key => { base[key] = extra[key]; });
    return base;
  }

  const items = [
    {
      created: 150, done: 146, measured: 116, type: "PROTECT_LIQUIDITY",
      text: "Build your emergency fund to 6 months",
      reason: "Your reserve covered about 3 months of commitments.",
      metric: "protectionGap", change: -40000, impact: 38200,
      before: { protectionGap: 166000 }, after: { protectionGap: 126000 }
    },
    {
      created: 120, done: 118, measured: 88, type: "OPP_DEBT_REDUCTION",
      text: "Pay ₱10,000 extra on BDO Visa Platinum",
      reason: "The card charges about 3.5% a month.",
      metric: "totalDebt", change: -25150, impact: 31400,
      before: { totalDebt: 598200 }, after: { totalDebt: 573050 }
    },
    {
      created: 105, done: 104, measured: 74, type: "OPP_INVESTMENT_DEPLOYMENT",
      text: "Move ₱25,000 of your mid-year bonus to investments",
      reason: "Bills were covered and the bonus was extra.",
      metric: "investedAssets", change: 28400, impact: 41750,
      before: { investedAssets: 168000 }, after: { investedAssets: 196400 }
    },
    {
      created: 90, done: 88, measured: 58, type: "IMPROVE_SAVINGS_RATE",
      text: "Set an automatic transfer to savings on payday",
      reason: "Food delivery and dining were up 18% on the month before.",
      metric: "netWorth", change: 36900, impact: 36900,
      before: {}, after: {}
    },
    {
      created: 70, done: 69, measured: 39, type: "OPP_PROTECTION_GAP",
      text: "Fill your emergency fund first",
      reason: "You had 5.2 of your 6 months saved.",
      metric: "protectionGap", change: -52000, impact: 44600,
      before: { protectionGap: 52000 }, after: { protectionGap: 0 }
    },
    {
      created: 60, done: 57, measured: 0, type: "OPP_GOAL_COMPLETION",
      text: "Complete New Laptop",
      reason: "Goal can be completed immediately.",
      metric: "goalSavings", status: "DEFERRED",
      change: 2000, impact: 9800,
      before: {}, after: {}
    }
  ];

  if (story === WP_DEMO_STORIES.BUILDING) {
    // The reserve isn't full yet in this story.
    items.splice(4, 1);
  }

  let netWorth = 291500;
  return items.map((item, index) => {
    const created = daysAgo(item.created);
    const done = daysAgo(item.done);
    const measuredDate = item.measured ? daysAgo(item.measured) : daysAgo(item.done - 30);
    const before = snapshot(created, netWorth, item.before);
    netWorth = demoRound_(netWorth + item.impact);
    const after = snapshot(measuredDate, netWorth, item.after);
    const metricLabel = {
      protectionGap: "Protection gap",
      totalDebt: "Debt",
      investedAssets: "Investments",
      netWorth: "Net worth",
      goalSavings: "Goal savings"
    }[item.metric];
    const days = Math.round((measuredDate - created) / 86400000);
    const signed = value => (value >= 0 ? "+" : "−") + "₱" +
      Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const changeText = (item.change >= 0 ? "up " : "down ") + "₱" +
      Math.abs(item.change).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const outcome = metricLabel + " " + changeText + " over " + days + " days" +
      (item.metric === "netWorth" ? "" : ", net worth " + signed(item.impact));
    const status = item.status || "COMPLETED";
    return {
      "Recommendation ID": "ADV_DEMO_" + demoPad_(index + 1),
      "Created Date": iso(created),
      "Recommendation": item.text,
      "Confidence": 88 + (index % 3) * 3,
      "Status": status,
      "Outcome": outcome,
      "Recommendation Type": item.type,
      "Reason": item.reason,
      "Priority Rank": 1,
      "Status Date": iso(done),
      "Completed Via": status === "COMPLETED" ? (index % 2 ? "MONTHLY_PLAN" : "MANUAL") : "",
      "Baseline Snapshot": JSON.stringify(before),
      "Outcome Metric": item.metric,
      "Outcome Snapshot": JSON.stringify(after),
      "Measured Date": iso(measuredDate),
      "Metric Change": item.change,
      "Wealth Impact": item.impact,
      "Outcome Result": status === "COMPLETED" ? "IMPROVED" : "NO_CHANGE"
    };
  });
}

// The last three months' plans, all finished.
function demoPastPlans_(todayStart) {
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const plans = [
    {
      back: 3,
      primary: "Build your emergency fund to 6 months",
      secondary: "Add ₱20,000 to your emergency fund",
      reason: "Your reserve covered 4.4 of 6 months.",
      steps: ["Preserve available cash reserves", "Avoid discretionary spending", "Increase liquidity coverage"],
      narrative: "Prevents future cash shortfalls and protects upcoming obligations.",
      impact: 20000
    },
    {
      back: 2,
      primary: "Set an automatic transfer to savings on payday",
      secondary: "Pay ₱10,000 extra on BDO Visa Platinum",
      reason: "Dining and food delivery ran above plan.",
      steps: ["Review this month's biggest expenses", "Set an automatic transfer to savings on payday", "Keep spending within Safe-To-Spend"],
      narrative: "Improves long-term wealth growth.",
      impact: 10000
    },
    {
      back: 1,
      primary: "Finish your emergency fund",
      secondary: "Move ₱12,000 to investments this payday",
      reason: "You were one payday away from 6 months saved.",
      steps: ["Move the suggested amount into the goal", "Mark the goal funded once it reaches its target", "Redirect its monthly contribution to the next priority"],
      narrative: "Accelerates goal completion and releases future capital.",
      impact: 12000
    }
  ];

  return plans.map(plan => {
    const month = new Date(todayStart.getFullYear(), todayStart.getMonth() - plan.back, 1);
    const created = new Date(month.getFullYear(), month.getMonth(), 2);
    const monthName = names[month.getMonth()];
    const steps = plan.steps.map((label, index) => ({
      id: "STEP" + String(index + 1).padStart(3, "0"),
      completed: true,
      label: label
    }));
    return {
      "Plan ID": "PLAN_" + month.getFullYear() + "_" + monthName.toUpperCase(),
      "Created Date": created.toISOString(),
      "Financial Month": monthName,
      "Financial Year": month.getFullYear(),
      "Primary Action": plan.primary,
      "Secondary Action": plan.secondary,
      "Wealth Impact": plan.impact,
      "Advisor Reason": plan.reason,
      "Status": "COMPLETED",
      "Confidence": 90,
      "Risk": "Protection requirements may remain underfunded.",
      "Wealth Impact Narrative": plan.narrative,
      "Alternatives": JSON.stringify([]),
      "Execution Steps": JSON.stringify(steps),
      "Completed Steps": steps.length,
      "Total Steps": steps.length
    };
  });
}

// Lets the automated tests (Node) load the story. Apps Script has
// no `module`, so this line does nothing there.
if (typeof module !== "undefined") {
  module.exports = { demoBuildDataset_, WP_DEMO_STORIES, WP_DEMO_ACCOUNT, WP_DEMO_TAB_HEADERS };
}
