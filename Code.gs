/*
Spreadsheet mode:
Every read and write resolves its sheet through
getSpreadsheet(mode) / getModeSheet(sheetName, mode),
with mode ("TEST" or "PERSONAL") passed from the frontend.
*/

/* ===================================================
    1. CONFIGURATION & CONSTANTS
=================================================== */
// Spreadsheet IDs live in Apps Script "Script Properties", not in
// this file, so they are not published in the GitHub repo.
// Set them once in Apps Script: Project Settings (gear icon) >
// Script Properties > Add script property:
//   TEST_SPREADSHEET_ID      = ID of the TEST spreadsheet
//   PERSONAL_SPREADSHEET_ID  = ID of the PERSONAL spreadsheet
// (The ID is the long part of the sheet's URL between /d/ and /edit.)
const SPREADSHEET_ID_PROPERTY = {
  TEST: "TEST_SPREADSHEET_ID",
  PERSONAL: "PERSONAL_SPREADSHEET_ID"
};

const SPREADSHEET_CACHE = {};

function getSpreadsheet(mode) {

  const cacheKey =
    mode === "PERSONAL"
      ? "PERSONAL"
      : "TEST";

  if (SPREADSHEET_CACHE[cacheKey]) {
    return SPREADSHEET_CACHE[cacheKey];
  }

  const propertyName =
    SPREADSHEET_ID_PROPERTY[cacheKey];

  const id =
    PropertiesService
      .getScriptProperties()
      .getProperty(propertyName);

  if (!id) {
    throw new Error(
      "Missing Script Property " + propertyName +
      ". In Apps Script open Project Settings > Script Properties " +
      "and add it with the spreadsheet ID."
    );
  }

  SPREADSHEET_CACHE[cacheKey] =
    SpreadsheetApp.openById(id.trim());

  return SPREADSHEET_CACHE[cacheKey];
}

const SHEET_TRANSACTIONS = "Transactions";
const SHEET_ACCOUNTS = "Accounts";
const SHEET_CATEGORIES = "Categories";
const SHEET_GOALS = "Goals";
const SHEET_RECURRING = "RecurringBills";
const SHEET_ADVISOR_MEMORY = "AdvisorMemory";
const SHEET_MONTHLY_PLANS = "MonthlyPlans";

// MonthlyPlans storage (DATA_MODEL_REGISTRY: Monthly Wealth Plan).
// The tab is created automatically, with these headers, the first
// time it is needed in each spreadsheet (TEST and PERSONAL).
const MONTHLY_PLAN_HEADERS = [
  "Plan ID",
  "Created Date",
  "Financial Month",
  "Financial Year",
  "Primary Action",
  "Secondary Action",
  "Wealth Impact",
  "Advisor Reason",
  "Status",
  "Confidence",
  "Risk",
  "Wealth Impact Narrative",
  "Alternatives",
  "Execution Steps",
  "Completed Steps",
  "Total Steps"
];

// Columns stored as plain text so Sheets never turns them into
// dates or numbers ("Nov", JSON arrays).
const MONTHLY_PLAN_TEXT_COLUMNS = [
  "Plan ID",
  "Financial Month",
  "Alternatives",
  "Execution Steps"
];

// AdvisorMemory storage (DATA_MODEL_REGISTRY: Advisor Memory).
// The first six columns are the original ones; the rest are added
// to the right automatically (TEST and PERSONAL), so existing rows
// and Recommendation IDs stay exactly as they are.
const ADVISOR_MEMORY_HEADERS = [
  "Recommendation ID",
  "Created Date",
  "Recommendation",
  "Confidence",
  "Status",
  "Outcome",
  "Recommendation Type",
  "Reason",
  "Priority Rank",
  "Status Date",
  "Completed Via",
  "Baseline Snapshot",
  "Outcome Metric",
  "Outcome Snapshot",
  "Measured Date",
  "Metric Change",
  "Wealth Impact",
  "Outcome Result"
];

const ADVISOR_MEMORY_TEXT_COLUMNS = [
  "Recommendation ID",
  "Recommendation Type",
  "Baseline Snapshot",
  "Outcome Snapshot",
  "Outcome Metric"
];

// Advisor Memory execution status (mirrors AdvisorMemoryStatus
// in intelligence.js).
const ADVISOR_MEMORY_STATUS = {
  PENDING: "PENDING",
  COMPLETED: "COMPLETED",
  DEFERRED: "DEFERRED",
  IGNORED: "IGNORED"
};

// Monthly Wealth Plan status enum (mirrors MonthlyPlanStatus
// in monthlyWealthPlanEngine.js).
const MONTHLY_PLAN_STATUS = {
  DRAFT: "DRAFT",
  ACTIVE: "ACTIVE",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  ABANDONED: "ABANDONED"
};

/* ===================================================
    2. WEB APP HANDLERS (ROUTERS)
=================================================== */

// ACCESS KEY
// Anyone who has the web app URL can call it, and the URL is in
// the public site. To lock it down, add the Script Property
// ACCESS_KEY (any long password). From then on:
//   - every request must be a POST that carries the same key,
//   - GET requests are refused completely, so the key and your
//     data never travel in a URL.
// Each browser asks for the key once and remembers it.
// Without ACCESS_KEY the app stays open, as before (this keeps the
// live site working while you deploy).
function getAccessKey() {
  const key = PropertiesService
    .getScriptProperties()
    .getProperty("ACCESS_KEY");

  return key ? key.trim() : "";
}

function accessDeniedResponse(message) {
  return createJsonResponse({
    success: false,
    accessDenied: true,
    error: message
  });
}

function doGet(e) {
  try {
    if (getAccessKey()) {
      return accessDeniedResponse(
        "This app is locked. Requests must be sent as POST with the access key."
      );
    }

    const params = e && e.parameter ? e.parameter : {};
    return routeWithSaveLock(params);
  } catch (err) {
    return createJsonResponse({ error: err.toString() });
  }
}

// The frontend posts a JSON object as text/plain (no CORS
// preflight). Every value is a string, the same as a GET query
// parameter, so all handlers below read params the same way.
function doPost(e) {
  try {
    const params = {};

    if (e && e.postData && e.postData.contents) {
      const contents = JSON.parse(e.postData.contents);
      Object.keys(contents).forEach(key => {
        const value = contents[key];
        params[key] =
          value === null || value === undefined
            ? String(value)
            : typeof value === "object"
              ? JSON.stringify(value)
              : String(value);
      });
    }

    const accessKey = getAccessKey();

    if (accessKey && params.key !== accessKey) {
      return accessDeniedResponse("Wrong or missing access key.");
    }

    delete params.key;

    // Newer app versions ask for what a save changed, so they can
    // update the screen without reloading everything (see
    // addSaveChanges). Older versions don't ask and get the same
    // answer as before.
    const wantChanges = params.returnChanges === "1";
    delete params.returnChanges;

    const output = routeWithSaveLock(params);

    return wantChanges ? addSaveChanges(output, params) : output;
  } catch (err) {
    return createJsonResponse({
      success: false,
      error: err.toString()
    });
  }
}

function routeRequest(params) {
    const action = params.action;

    switch (action) {
      case "getAllData":
        return getAllData(params.mode);
      case "getTransactions":
        return createJsonResponse(getTransactions(params.mode));
      case "addTransaction":
        return addTransaction(params);
      case "updateTransaction":
        return updateTransaction(params);
      case "deleteTransaction":
        return deleteTransaction(params);
      // Add these cases to doGet(e) switch statement:
      case "addAccount":
        return addAccount(params);

      case "updateAccount":
        return updateAccount(params);

      case "archiveAccount":
        return archiveAccount(params);

      case "deleteAccount":
        return deleteAccount(params);
      case "getCategories":
        return createJsonResponse(getCategories(params.mode));
      case "getGoals":
        return createJsonResponse(getGoals(params.mode));
      case "addGoal":
          return addGoal(params);
      case "updateGoal":
          return updateGoal(params);
      case "markGoalFunded":
          return markGoalFunded(params);
      case "graduateGoal":
          return graduateGoal(params);
      case "archiveGoal":
          return archiveGoal(params);
      case "deleteGoal":
          return deleteGoal(params);
      case "addAdvisorMemory":
          return addAdvisorMemory(params);
      case "updateAdvisorMemory":
          return updateAdvisorMemory(params);
      case "saveAdvisorRecommendations":
          return createJsonResponse(saveAdvisorRecommendations(params));
      case "recordAdvisorOutcomes":
          return createJsonResponse(recordAdvisorOutcomes(params));
      case "getMonthlyPlans":
          return createJsonResponse(getMonthlyPlans(params.mode));
      case "saveMonthlyPlan":
          return createJsonResponse(saveMonthlyPlan(params));
      case "updateMonthlyPlanStep":
          return createJsonResponse(updateMonthlyPlanStep(params));
      case "addCategory":
      return addCategory({
          mode: params.mode,
          budgetType: params.budgetType,
          group: params.group,
          categoryName: params.categoryName,
          preferredFundingSource: params.preferredFundingSource
      });
      case "deleteCategory":
          return deleteCategory({
              mode: params.mode,
              categoryId: params.categoryId
          });
      case "updateCategory":
          return updateCategory({
              mode: params.mode,
              categoryId: params.categoryId,
              budgetType: params.budgetType,
              group: params.group,
              categoryName: params.categoryName,
              preferredFundingSource: params.preferredFundingSource
          });
      case "addRecurringBill":
        return createJsonResponse(addRecurringBill(params));
      case "deleteRecurringBill":
        return createJsonResponse(
            deleteRecurringBill({
                mode: params.mode,
                billId: params.billId
            })
        );
      case "updateRecurringBill":
          return createJsonResponse(
              updateRecurringBill({
                  mode: params.mode,
                  billId: params.billId,
                  billName: params.billName,
                  commitmentType: params.commitmentType,
                  budgetType: params.budgetType,
                  budgetPosition: params.budgetPosition,
                  amountType: params.amountType,
                  amount: params.amount,
                  dueDay: params.dueDay,
                  account: params.account
              })
          );
      case "generateBills":
        return createJsonResponse(
            generateBills(params.mode)
        );
      case "generateSingleBill":
          return createJsonResponse(
              generateSingleBill(params)
          );
      case "saveDebtSetup":
          return createJsonResponse(saveDebtSetup(params));
      case "saveBillArrived":
          return createJsonResponse(saveBillArrived(params));
      default:
        return createJsonResponse({ error: "Invalid Action: " + action });
    }
}

/* ===================================================
    2b. ONE SAVE AT A TIME
    Saves that add or change rows wait their turn, so two
    saves arriving together (a double tap, or the phone
    sending waiting saves while you save something new) can't
    both miss each other's row and add it twice.
=================================================== */

// These already take the same lock inside, so they skip it here.
const SELF_LOCKING_ACTIONS = [
  "saveAdvisorRecommendations",
  "recordAdvisorOutcomes",
  "saveMonthlyPlan",
  "updateMonthlyPlanStep"
];

function routeWithSaveLock(params) {
  const action = String(params.action || "");
  const isRead = /^get/.test(action);

  if (
    isRead ||
    SELF_LOCKING_ACTIONS.indexOf(action) !== -1 ||
    typeof LockService === "undefined"
  ) {
    return routeRequest(params);
  }

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(20000)) {
    return createJsonResponse({
      success: false,
      busy: true,
      error: "The sheet is busy with another save. Please try again in a moment."
    });
  }

  try {
    return routeRequest(params);
  } finally {
    lock.releaseLock();
  }
}

/* ===================================================
    2c. TEXT STAYS TEXT
    Google Sheets treats typed text that starts with = + - or @
    as a formula or a number ("+63 917..." loses its +, and
    "=..." would run as a formula). Statement import and
    screenshot scanning bring in text nobody typed, so names
    and details get a leading ' : Sheets hides it and keeps the
    text exactly as written.
=================================================== */
function sheetText(value) {
  if (value === null || value === undefined) return value;
  const text = String(value);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

/* ===================================================
    2a. WHAT A SAVE CHANGED
    After a save the app used to reload every tab of the Sheet
    (getAllData). Now the save's answer carries only what it
    changed: the one activity row for activity saves, or the
    one tab a save touched. The app patches its copy with it.
=================================================== */

// Which tab each save touches. "row" means only the saved
// activity row is sent back; "table" means the whole tab.
const SAVE_CHANGES = {
  addTransaction: { table: "transactions", row: true },
  updateTransaction: { table: "transactions", row: true },
  deleteTransaction: { table: "transactions", row: true },
  generateBills: { table: "transactions" },
  generateSingleBill: { table: "transactions", row: true },
  addAccount: { table: "accounts" },
  updateAccount: { table: "accounts" },
  archiveAccount: { table: "accounts" },
  deleteAccount: { table: "accounts" },
  addGoal: { table: "goals" },
  updateGoal: { table: "goals" },
  markGoalFunded: { table: "goals" },
  graduateGoal: { table: "goals" },
  archiveGoal: { table: "goals" },
  deleteGoal: { table: "goals" },
  addCategory: { table: "categories" },
  updateCategory: { table: "categories" },
  deleteCategory: { table: "categories" },
  addRecurringBill: { table: "recurringBills" },
  updateRecurringBill: { table: "recurringBills" },
  deleteRecurringBill: { table: "recurringBills" },
  addAdvisorMemory: { table: "advisorMemory" },
  updateAdvisorMemory: { table: "advisorMemory" },
  saveAdvisorRecommendations: { table: "advisorMemory" },
  recordAdvisorOutcomes: { table: "advisorMemory" },
  saveMonthlyPlan: { table: "monthlyPlans" },
  updateMonthlyPlanStep: { table: "monthlyPlans" },
  saveDebtSetup: { tables: ["accounts", "recurringBills"] },
  saveBillArrived: { table: "recurringBills" }
};

function readTable(table, mode) {
  switch (table) {
    case "accounts": return getAccounts(mode);
    case "categories": return getCategories(mode);
    case "goals": return getGoals(mode);
    case "transactions": return getTransactions(mode);
    case "recurringBills": return getRecurringBills(mode);
    case "advisorMemory": return getAdvisorMemory(mode);
    case "monthlyPlans": return getMonthlyPlans(mode);
  }
  return null;
}

// Adds { changes: [...] } to a successful save's answer.
// Anything unexpected leaves the answer exactly as it was, and
// the app then reloads everything, as before.
function addSaveChanges(output, params) {
  try {
    const plan = SAVE_CHANGES[params.action];
    if (!plan) return output;

    const result = JSON.parse(output.getContent());
    if (!result || result.success === false || result.error) return output;

    if (plan.tables) {
      const changes = plan.tables.map(table => ({ table: table, rows: readTable(table, params.mode) }));
      if (changes.some(change => !change.rows)) return output;
      result.changes = changes;
      return createJsonResponse(result);
    }

    let change;

    if (plan.row) {
      const id = String(result.id || params.id || "").trim();
      if (!id) return output;

      const row = params.action === "deleteTransaction"
        ? null
        : getTransactions(params.mode).find(tx => String(tx.transactionId).trim() === id);

      change = row
        ? { table: "transactions", key: "transactionId", upsert: [row] }
        : { table: "transactions", key: "transactionId", remove: [id] };
    } else {
      const rows = readTable(plan.table, params.mode);
      if (!rows) return output;
      change = { table: plan.table, rows: rows };
    }

    result.changes = [change];
    return createJsonResponse(result);
  } catch (err) {
    return output;
  }
}

/* ===================================================
    3. READ OPERATIONS
=================================================== */
function getAllData(mode) {
  return createJsonResponse({
    accounts: getAccounts(mode),
    categories: getCategories(mode),
    goals: getGoals(mode),
    transactions: getTransactions(mode),
    recurringBills: getRecurringBills(mode),
    advisorMemory: getAdvisorMemory(mode),
    monthlyPlans: getMonthlyPlans(mode)
  });
}

function getTransactions(mode) {
  const sheet = getSpreadsheet(mode).getSheetByName(SHEET_TRANSACTIONS);
  if (!sheet) return [];
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  
  const headers = data.shift();

  return data.map((row, index) => {
    const obj = {
      rowNumber: index + 2
    };

    headers.forEach((header, colIndex) => {
      obj[String(header).trim()] = row[colIndex];
    });

    obj.transactionId = obj["Transaction ID"] || "";
    obj.Date = obj["Date"] || obj.date || "";
    obj.Amount = Number(obj["Amount"] || obj.amount || 0);
    obj.Details = obj["Details"] || obj.details || "";
    obj.Account = obj["Account"] || obj.account || "";
    obj.budgetType = obj["Budget Type"] || obj.budgetType || "";
    obj.budgetPosition = obj["Budget Position"] || obj.budgetPosition || obj.Category || "";
    obj.transferToAccount = obj["Transfer To Account"] || obj.transferToAccount || "";
    obj.recurringBillId = obj["Recurring Bill ID"] || "";
    obj.accountId = obj["Account ID"] || "";
    obj.transferToAccountId = obj["Transfer To Account ID"] || "";

    return obj;
  });
}

function getCategories(mode) {
  return getSheetObjects(SHEET_CATEGORIES,mode).map(row => ({
    categoryId: row["Category ID"] || "",
    budgetType: row["Budget Type"] || "Expense",
    group: row["Group"] || "Other",
    categoryName: row["Category Name"] || "",
    preferredFundingSource: row["Preferred Funding Source"] || "",
    preferredFundingSourceId: row["Preferred Funding Source ID"] || ""
  }));
}

function getGoals(mode) {

  return getSheetObjects(
      SHEET_GOALS,
      mode
  ).map(row => {

    const current =
      Number(row["Current"] || 0);

    const target =
      Number(row["Target"] || 0);

    return {

      goalId:
          row["Goal ID"] || "",

      goal:
          row["Goal"] || "",

      target:
          target,

      current:
          current,

      monthlyContribution:
          Number(
              row["Monthly Contribution"] || 0
          ),

      goalMode:
          row["Goal Mode"] || "VIRTUAL",

      protectionRole:
          row["Protection Role"] || "OPTIONAL",

      goalAccountId:
          row["Goal Account ID"] || "",

      status:
          row["Status"] || "ACTIVE",

      graduatedDate:
          row["Graduated Date"] || "",

      archivedDate:
          row["Archived Date"] || ""

    };
  });
}

function addGoal(data) {

  const sheet =
      getModeSheet(
          SHEET_GOALS,
          data.mode
      );

  if (!sheet) {
      return createJsonResponse({
          success: false,
          error: "Goals sheet not found"
      });
  }

  const cols =
      getColumnIndexMap(
          SHEET_GOALS,
          data.mode
      );

  const goalId =
      generatePrefixedId("GOAL");

  const row =
      new Array(
          sheet.getLastColumn()
      ).fill("");

  if (cols["Goal ID"])
      row[cols["Goal ID"] - 1] =
          goalId;

  if (cols["Goal"])
      row[cols["Goal"] - 1] =
          sheetText(data.goal || "");

  if (cols["Target"])
      row[cols["Target"] - 1] =
          Number(data.target || 0);

  if (cols["Current"])
      row[cols["Current"] - 1] =
          Number(data.current || 0);

  if (cols["Monthly Contribution"])
      row[
          cols["Monthly Contribution"] - 1
      ] =
          Number(
              data.monthlyContribution || 0
          );

  if (cols["Goal Mode"])
      row[cols["Goal Mode"] - 1] =
          data.goalMode || "VIRTUAL";

  if (cols["Protection Role"])
      row[cols["Protection Role"] - 1] =
          data.protectionRole || "OPTIONAL";

  if (cols["Goal Account ID"])
      row[cols["Goal Account ID"] - 1] =
          data.goalAccountId || "";

  if (cols["Status"])
      row[
          cols["Status"] - 1
      ] =
          data.status || "ACTIVE";

  sheet.appendRow(row);

  return createJsonResponse({
      success: true,
      goalId: goalId
  });
}

function updateGoal(data) {

  const sheet =
      getModeSheet(
          SHEET_GOALS,
          data.mode
      );

  if (!sheet) {
      return createJsonResponse({
          success: false,
          error: "Goals sheet not found"
      });
  }

  const goalId =
      String(
          data.goalId || ""
      ).trim();

  if (!goalId) {
      return createJsonResponse({
          success: false,
          error: "Missing Goal ID"
      });
  }

  const cols =
      getColumnIndexMap(
          SHEET_GOALS,
          data.mode
      );

  const values =
      sheet
        .getDataRange()
        .getValues();

  const idCol =
      cols["Goal ID"] - 1;

  let rowIndex = -1;

  for (
      let i = 1;
      i < values.length;
      i++
  ) {
      if (
          String(
              values[i][idCol]
          ).trim() === goalId
      ) {
          rowIndex = i + 1;
          break;
      }
  }

  if (rowIndex === -1) {
      return createJsonResponse({
          success: false,
          error: "Goal not found"
      });
  }

  if (cols["Goal"] && data.goal)
      sheet.getRange(
          rowIndex,
          cols["Goal"]
      ).setValue(sheetText(data.goal));

  if (cols["Target"])
      sheet.getRange(
          rowIndex,
          cols["Target"]
      ).setValue(
          Number(data.target || 0)
      );

  if (cols["Current"])
      sheet.getRange(
          rowIndex,
          cols["Current"]
      ).setValue(
          Number(data.current || 0)
      );

  if (
      cols["Monthly Contribution"]
  )
      sheet.getRange(
          rowIndex,
          cols[
            "Monthly Contribution"
          ]
      ).setValue(
          Number(
             data.monthlyContribution || 0
          )
      );

  if (cols["Goal Mode"]) {
      sheet.getRange(
          rowIndex,
          cols["Goal Mode"]
      ).setValue(
          data.goalMode || "VIRTUAL"
      );
  }

  if (cols["Protection Role"]) {
      sheet.getRange(
          rowIndex,
          cols["Protection Role"]
      ).setValue(
          data.protectionRole || "OPTIONAL"
      );
  }

  if (cols["Goal Account ID"]) {
      sheet.getRange(
          rowIndex,
          cols["Goal Account ID"]
      ).setValue(
          data.goalAccountId || ""
      );
  }

  const calculatedStatus =
      getGoalStatus({
          current: data.current || 0,
          target: data.target || 0,
          status: data.status || "ACTIVE"
      });

  if (cols["Status"]) {
      sheet.getRange(
          rowIndex,
          cols["Status"]
      ).setValue(
          calculatedStatus
      );
  }

  return createJsonResponse({
      success: true
  });
}

function markGoalFunded(data) {

    const sheet =
        getModeSheet(
            SHEET_GOALS,
            data.mode
        );

    const cols =
        getColumnIndexMap(
            SHEET_GOALS,
            data.mode
        );

    const values =
        sheet.getDataRange().getValues();

    const idCol =
        cols["Goal ID"] - 1;

    for (let i = 1; i < values.length; i++) {

        if (
            String(values[i][idCol]).trim() ===
            String(data.goalId).trim()
        ) {

            sheet.getRange(
                i + 1,
                cols["Status"]
            ).setValue("FUNDED");

            return createJsonResponse({
                success: true
            });
        }
    }

    return createJsonResponse({
        success: false,
        error: "Goal not found"
    });
}

function graduateGoal(data) {

    const sheet =
        getModeSheet(
            SHEET_GOALS,
            data.mode
        );

    const cols =
        getColumnIndexMap(
            SHEET_GOALS,
            data.mode
        );

    const values =
        sheet.getDataRange().getValues();

    const idCol =
        cols["Goal ID"] - 1;

    for (let i = 1; i < values.length; i++) {

        if (
            String(values[i][idCol]).trim() ===
            String(data.goalId).trim()
        ) {

            sheet.getRange(
                i + 1,
                cols["Status"]
            ).setValue("GRADUATED");

            if (cols["Graduated Date"]) {
                sheet.getRange(
                    i + 1,
                    cols["Graduated Date"]
                ).setValue(new Date());
            }

            return createJsonResponse({
                success: true
            });
        }
    }

    return createJsonResponse({
        success: false,
        error: "Goal not found"
    });
}

function archiveGoal(data) {

  const sheet =
      getModeSheet(
          SHEET_GOALS,
          data.mode
      );

  if (!sheet) {
      return createJsonResponse({
          success: false,
          error: "Goals sheet not found"
      });
  }

  const goalId =
      String(
          data.goalId || ""
      ).trim();

  const cols =
      getColumnIndexMap(
          SHEET_GOALS,
          data.mode
      );

  const values =
      sheet
        .getDataRange()
        .getValues();

  const idCol =
      cols["Goal ID"] - 1;

  for (
      let i = 1;
      i < values.length;
      i++
  ) {

      if (
          String(
              values[i][idCol]
          ).trim() === goalId
      ) {

          if (cols["Status"]) {
              sheet.getRange(
                  i + 1,
                  cols["Status"]
              ).setValue(
                  "ARCHIVED"
              );
          }

          if (
              cols["Archived Date"]
          ) {
              sheet.getRange(
                  i + 1,
                  cols["Archived Date"]
              ).setValue(
                  new Date()
              );
          }

          return createJsonResponse({
              success: true
          });
      }
  }

  return createJsonResponse({
      success: false,
      error: "Goal not found"
  });
}

function deleteGoal(data) {

  const sheet =
      getModeSheet(
          SHEET_GOALS,
          data.mode
      );

  if (!sheet) {
      return createJsonResponse({
          success: false,
          error: "Goals sheet not found"
      });
  }

  const goalId =
      String(
          data.goalId || ""
      ).trim();

  const cols =
      getColumnIndexMap(
          SHEET_GOALS,
          data.mode
      );

  const dataRange =
      sheet
        .getDataRange()
        .getValues();

  const idCol =
      cols["Goal ID"] - 1;

  for (
      let i = 1;
      i < dataRange.length;
      i++
  ) {

      if (
          String(
              dataRange[i][idCol]
          ).trim() === goalId
      ) {

          sheet.deleteRow(
              i + 1
          );

          return createJsonResponse({
              success: true
          });
      }
  }

  return createJsonResponse({
      success: false,
      error: "Goal not found"
  });
}

/* ===================================================
    ACCOUNT CRUD OPERATIONS
=================================================== */

function getAccounts(mode) {
  return getSheetObjects(SHEET_ACCOUNTS,mode)
    .map(row => {
      const activeRaw = String(row["Active"] || "").trim().toLowerCase();
      const isActive = activeRaw === "yes" || activeRaw === "true" || row["Active"] === true;
      const reconciledBalance =
          Number(
              row["Last Reconciled Balance"] || 0
          );


      return {
        accountId: row["Account ID"] || "",
        accountName: row["Account Name"] || "",
        name: row["Account Name"] || "",
        type: row["Type"] || "",
        assetClass: row["Asset Class"] || "",
        openingBalance: Number(row["Opening Balance"] || 0),
        currentBalance: 0,
        balance: 0,
        active: isActive,
        netWorthType: row["Net Worth Type"] || "Asset",
        lastReconciledDate: row["Last Reconciled Date"] || "",
        lastReconciledBalance: reconciledBalance,
        protected:
            String(
                row["Protected"] || ""
            ).toLowerCase() === "true",

        minimumBalance:
            Number(
                row["Minimum Balance"] || 0
            ),
        icon: row["Icon"] !== undefined ? String(row["Icon"] || "") : null,
        reconciled: false,
        // How a debt gets paid (cards, loans, one-time debts).
        // Blank on assets and on debts not set up yet.
        debtKind: String(row["Debt Kind"] || "").trim().toUpperCase(),
        statementDay: Number(row["Statement Day"] || 0),
        debtDueDay: Number(row["Due Day"] || 0),
        payPlan: String(row["Pay Plan"] || "").trim().toUpperCase(),
        paymentAmount: Number(row["Payment Amount"] || 0),
        minimumPercent: Number(row["Minimum Percent"] || 0),
        payFromAccountId: String(row["Pay From Account ID"] || "").trim(),
        debtDueDate: debtDateText(row["Due Date"]),
        splitInterest: String(row["Split Interest"] || "").toLowerCase() === "true",
        lastStatementDate: debtDateText(row["Last Statement Date"]),
        lastStatementAmount:
            row["Last Statement Amount"] === "" || row["Last Statement Amount"] === undefined
                ? null
                : Number(row["Last Statement Amount"]),
        interestRate:
            row["Interest Rate"] === "" || row["Interest Rate"] === undefined
                ? null
                : Number(row["Interest Rate"]),
        ratePer: String(row["Rate Per"] || "").trim().toLowerCase()
      };
    })
    .filter(acc =>
        acc.accountName !== "" &&
        acc.active === true
    );
}

/** CREATE: Add new account */
function addAccount(data) {
  const sheet =
      getModeSheet(
          SHEET_ACCOUNTS,
          data.mode
      );
  if (!sheet) return createJsonResponse({ success: false, error: "Accounts sheet not found" });

  const cols =
      getColumnIndexMap(
          SHEET_ACCOUNTS,
          data.mode
      );

  const accountId = generatePrefixedId("ACC");
  const iconCol = data.icon ? ensureAccountIconColumn(sheet) : 0;
  const row = new Array(sheet.getLastColumn()).fill("");
  if (iconCol) row[iconCol - 1] = cleanAccountIcon(data.icon);

  if (cols["Account ID"]) row[cols["Account ID"] - 1] = accountId;
  if (cols["Account Name"]) row[cols["Account Name"] - 1] = sheetText(data.name || data.accountName || "");
  if (cols["Net Worth Type"]) row[cols["Net Worth Type"] - 1] = data.netWorthType || "Asset";
  if (cols["Type"]) row[cols["Type"] - 1] = data.type || data.assetClass || "Cash";
  if (cols["Asset Class"]) row[cols["Asset Class"] - 1] = data.assetClass || "Cash";
  if (cols["Opening Balance"]) row[cols["Opening Balance"] - 1] = Number(data.currentBalance || data.openingBalance || 0);
  if (cols["Active"]) row[cols["Active"] - 1] = "Yes";
  if (cols["Protected"])
      row[cols["Protected"] - 1] =
          String(data.protected) === "true";

  if (cols["Minimum Balance"])
      row[cols["Minimum Balance"] - 1] =
          Number(data.minimumBalance || 0);

  sheet.appendRow(row);
  return createJsonResponse({ success: true, accountId: accountId });
}

/**
 * UPDATE: Edits account details or balance with environment mode support
 */
function updateAccount(data) {
  const mode = data.mode;
  const sheet = getModeSheet(SHEET_ACCOUNTS, mode);
  if (!sheet) return createJsonResponse({ success: false, error: "Accounts sheet not found" });

  const accountId = String(data.accountId || data.id || "").trim();
  if (!accountId) return createJsonResponse({ success: false, error: "Missing Account ID" });

  const cols = getColumnIndexMap(SHEET_ACCOUNTS, mode);
  const idColIndex = cols["Account ID"] - 1;
  const values = sheet.getDataRange().getValues();

  let rowIndex = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]).trim() === accountId) {
      rowIndex = i + 1;
      break;
    }
  }

  if (rowIndex === -1) return createJsonResponse({ success: false, error: "Account not found" });

  const accountName = data.name !== undefined ? data.name : data.accountName;
  if (cols["Account Name"] && accountName !== undefined) {
    sheet.getRange(rowIndex, cols["Account Name"]).setValue(sheetText(accountName));
  }
  if (cols["Net Worth Type"] && data.netWorthType !== undefined) {
    sheet.getRange(rowIndex, cols["Net Worth Type"]).setValue(data.netWorthType);
  }
  if (cols["Type"] && data.type !== undefined) {
    sheet.getRange(rowIndex, cols["Type"]).setValue(data.type);
  }
  if (cols["Asset Class"] && data.assetClass !== undefined) {
    sheet.getRange(rowIndex, cols["Asset Class"]).setValue(data.assetClass);
  }
  if (cols["Opening Balance"] && data.openingBalance !== undefined) {
    sheet.getRange(rowIndex, cols["Opening Balance"]).setValue(Number(data.openingBalance));
  }
  if (cols["Current Balance"] && data.currentBalance !== undefined) {
    sheet.getRange(rowIndex, cols["Current Balance"]).setValue(Number(data.currentBalance));
  }
  if (cols["Protected"] && data.protected !== undefined) {
    sheet.getRange(
      rowIndex,
      cols["Protected"]
    ).setValue(
      String(data.protected) === "true" ||
      data.protected === true
    );
  }

  if (cols["Minimum Balance"] && data.minimumBalance !== undefined) {
    sheet.getRange(
      rowIndex,
      cols["Minimum Balance"]
    ).setValue(
      Number(data.minimumBalance)
    );
  }

  if (data.icon !== undefined) {
    sheet.getRange(rowIndex, ensureAccountIconColumn(sheet)).setValue(cleanAccountIcon(data.icon));
  }

  return createJsonResponse({ success: true, accountId: accountId });
}

/* ACCOUNT ICON: the badge each account shows ("", "plain",
   "icon:<name>" or "initials:<up to 4>"). The Icon column is
   added to the Accounts sheet the first time it is needed. */
function ensureAccountIconColumn(sheet) {
  const lastCol = sheet.getLastColumn();
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const found = headers.indexOf("Icon");
  if (found >= 0) return found + 1;
  sheet.getRange(1, lastCol + 1).setValue("Icon");
  return lastCol + 1;
}

function cleanAccountIcon(value) {
  const text = String(value || "").trim();
  if (/^(plain|auto|icon:[a-z-]{1,30}|initials:[^|]{1,4})(\|[a-z]{1,12})?$/.test(text)) return text;
  return "";
}

/**
 * DELETE: Soft delete with cascade safety check for linked Goals & Recurring Bills
 */
function deleteAccount(data) {
  const mode = data.mode;
  const sheet = getModeSheet(SHEET_ACCOUNTS, mode);
  if (!sheet) return createJsonResponse({ success: false, error: "Accounts sheet not found" });

  const accountId = String(data.accountId || data.id || "").trim();
  if (!accountId) return createJsonResponse({ success: false, error: "Missing Account ID" });

  // 1. Dependency / Cascade Check (Recurring Bills & Goals)
  const linkedDependencies = checkAccountDependencies(accountId, mode);
  if (linkedDependencies.hasDependencies && !data.forceDelete) {
    return createJsonResponse({
      success: false,
      requiresConfirmation: true,
      message: `Account is linked to ${linkedDependencies.summary}. Please confirm deletion or reassign.`,
      dependencies: linkedDependencies
    });
  }

  // 2. Locate and Soft Delete Account
  const cols = getColumnIndexMap(SHEET_ACCOUNTS, mode);
  const idColIndex = cols["Account ID"] - 1;
  const values = sheet.getDataRange().getValues();

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]).trim() === accountId) {
      if (cols["Active"]) {
        sheet.getRange(i + 1, cols["Active"]).setValue("No"); // Soft delete
      } else {
        sheet.deleteRow(i + 1); // Hard delete fallback
      }
      return createJsonResponse({ success: true, deletedAccountId: accountId });
    }
  }

  return createJsonResponse({ success: false, error: "Account ID not found" });
}

/**
 * HELPER: Checks for active dependencies before deletion
 */
function checkAccountDependencies(accountId, mode) {
  let linkedBillsCount = 0;
  let linkedGoalsCount = 0;

  // Check Recurring Bills using SHEET_RECURRING constant
  const billsSheet = getModeSheet(SHEET_RECURRING, mode);
  if (billsSheet) {
    const cols = getColumnIndexMap(SHEET_RECURRING, mode);
    if (cols["Account ID"]) {
      const values = billsSheet.getDataRange().getValues();
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][cols["Account ID"] - 1]).trim() === String(accountId).trim()) {
          linkedBillsCount++;
        }
      }
    }
  }

  // Check Goals
  const goalsSheet = getModeSheet(SHEET_GOALS, mode);
  if (goalsSheet) {
    const cols = getColumnIndexMap(SHEET_GOALS, mode);
    const idCol = cols["Goal Account ID"] || cols["Account ID"] || cols["Preferred Funding Source ID"];
    if (idCol) {
      const values = goalsSheet.getDataRange().getValues();
      for (let i = 1; i < values.length; i++) {
        if (String(values[i][idCol - 1]).trim() === String(accountId).trim()) {
          linkedGoalsCount++;
        }
      }
    }
  }

  const parts = [];
  if (linkedBillsCount > 0) parts.push(`${linkedBillsCount} recurring bill(s)`);
  if (linkedGoalsCount > 0) parts.push(`${linkedGoalsCount} goal(s)`);

  return {
    hasDependencies: parts.length > 0,
    linkedBillsCount,
    linkedGoalsCount,
    summary: parts.join(" and ")
  };
}

function archiveAccount(params) {
  if (!params.accountId) return { success: false, message: "Missing Account ID" };

  const sheet =
      getModeSheet(
          SHEET_ACCOUNTS,
          params.mode
      );
  const cols =
      getColumnIndexMap(
          SHEET_ACCOUNTS,
          params.mode
      );
  const data = sheet.getDataRange().getValues();
  const idCol = cols["Account ID"] - 1;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][idCol]).trim() === String(params.accountId).trim()) {
      sheet.getRange(i + 1, cols["Active"]).setValue(false);
      return createJsonResponse({
        success: true, message: "Account archived successfully"
        });
    }
  }

  return { success: false, message: "Account ID not found" };
}



/* ===================================================
    DEBTS: how a card, loan or one-time debt gets paid
    The debt facts live on the liability's own row in
    Accounts. Each debt has ONE linked payment bill in
    RecurringBills (its "Transfer To Account ID" is the debt),
    so Plan, payday steps and Safe to Spend keep using bills.
    The columns are added the first time they are needed.
=================================================== */

const DEBT_ACCOUNT_COLUMNS = [
  "Debt Kind", "Statement Day", "Due Day", "Pay Plan", "Payment Amount",
  "Minimum Percent", "Pay From Account ID", "Due Date", "Split Interest",
  "Last Statement Date", "Last Statement Amount", "Interest Rate", "Rate Per"
];

const BILL_EXTRA_COLUMNS = [
  "Transfer To Account", "Transfer To Account ID", "Billed Amount", "Billed Due Date"
];

// App field -> Accounts column, for saveDebtSetup.
const DEBT_FIELDS = {
  debtKind: "Debt Kind",
  statementDay: "Statement Day",
  dueDay: "Due Day",
  payPlan: "Pay Plan",
  paymentAmount: "Payment Amount",
  minimumPercent: "Minimum Percent",
  payFromAccountId: "Pay From Account ID",
  dueDate: "Due Date",
  splitInterest: "Split Interest",
  lastStatementDate: "Last Statement Date",
  lastStatementAmount: "Last Statement Amount",
  interestRate: "Interest Rate",
  ratePer: "Rate Per"
};

const DEBT_KINDS = ["CARD", "LOAN", "ONE_TIME"];
const PAY_PLANS = ["FULL", "MINIMUM", "FIXED"];

// A sheet date (Date or text) as yyyy-MM-dd, or "".
function debtDateText(value) {
  if (value === null || value === undefined || value === "") return "";
  if (value instanceof Date || Object.prototype.toString.call(value) === "[object Date]") {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  const text = String(value).trim().replace(/^'/, "");
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : "";
}

// One field's value as it is written to the sheet, or undefined
// when the value can't be right (it is then left as it was).
function cleanDebtValue(field, value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  switch (field) {
    case "debtKind": {
      const kind = text.toUpperCase();
      return DEBT_KINDS.indexOf(kind) !== -1 ? kind : undefined;
    }
    case "payPlan": {
      const plan = text.toUpperCase();
      return plan === "" || PAY_PLANS.indexOf(plan) !== -1 ? plan : undefined;
    }
    case "statementDay":
    case "dueDay": {
      if (text === "") return "";
      const day = Math.floor(Number(text));
      return day >= 1 && day <= 31 ? day : undefined;
    }
    case "paymentAmount":
    case "minimumPercent":
    case "lastStatementAmount":
    case "interestRate": {
      if (text === "") return "";
      const n = Number(text);
      return isFinite(n) && n >= 0 && n < 1e10 ? Math.round(n * 100) / 100 : undefined;
    }
    case "dueDate":
    case "lastStatementDate":
      if (text === "") return "";
      // A leading ' keeps it as text, so it reads back the same.
      return /^\d{4}-\d{2}-\d{2}$/.test(text) ? "'" + text : undefined;
    case "splitInterest":
      return text === "true";
    case "ratePer":
      return text === "" || text === "month" || text === "year" ? text : undefined;
    case "payFromAccountId":
      return sheetText(text);
  }
  return undefined;
}

// Saves how a debt gets paid, and its one linked payment bill,
// together. Only the fields sent are changed. With saveBill "0"
// only the account is updated (a statement check, for example).
// linkBillId links an existing Debt bill (your House Loan bill)
// instead of making a new one.
function saveDebtSetup(params) {
  const mode = params.mode;
  const accountId = String(params.accountId || "").trim();
  if (!accountId) return { success: false, error: "Missing Account ID" };

  const accountSheet = ensureSheetWithHeaders(SHEET_ACCOUNTS, DEBT_ACCOUNT_COLUMNS, mode);
  const cols = getColumnIndexMap(SHEET_ACCOUNTS, mode);
  const values = accountSheet.getDataRange().getValues();
  const idCol = cols["Account ID"] - 1;

  let rowNumber = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idCol]).trim() === accountId) {
      rowNumber = i + 1;
      break;
    }
  }
  if (rowNumber === -1) return { success: false, error: "Account not found" };

  const row = values[rowNumber - 1];
  const netWorthType = cols["Net Worth Type"] ? String(row[cols["Net Worth Type"] - 1] || "") : "";
  if (netWorthType && netWorthType !== "Liability") {
    return { success: false, error: "Only a loan, card or other debt can be set up this way." };
  }

  Object.keys(DEBT_FIELDS).forEach(field => {
    if (params[field] === undefined) return;
    const value = cleanDebtValue(field, params[field]);
    if (value === undefined) return;
    const col = cols[DEBT_FIELDS[field]];
    if (col) accountSheet.getRange(rowNumber, col).setValue(value);
  });

  if (String(params.saveBill) === "0") {
    return { success: true, accountId: accountId };
  }

  const accountName = cols["Account Name"] ? String(row[cols["Account Name"] - 1] || "") : "";
  const billId = saveDebtBill(params, accountId, accountName);
  return { success: true, accountId: accountId, billId: billId };
}

// The debt's payment bill: found by its link, or the bill named
// in linkBillId, or a new one.
function saveDebtBill(params, accountId, accountName) {
  const mode = params.mode;
  const sheet = ensureSheetWithHeaders(SHEET_RECURRING, BILL_EXTRA_COLUMNS, mode);
  const cols = getColumnIndexMap(SHEET_RECURRING, mode);
  const values = sheet.getDataRange().getValues();
  const col = name => cols[name] ? cols[name] - 1 : -1;
  const linkBillId = String(params.linkBillId || "").trim();

  let rowNumber = -1;
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    const active = col("Active") < 0 || String(r[col("Active")]).toLowerCase() !== "false";
    const linked = col("Transfer To Account ID") >= 0 &&
        String(r[col("Transfer To Account ID")]).trim() === accountId &&
        String(r[col("Commitment Type")] || "").toUpperCase() === "DEBT";
    if ((linked && active) || (linkBillId && String(r[col("Bill ID")]).trim() === linkBillId)) {
      rowNumber = i + 1;
      break;
    }
  }

  const kind = String(params.debtKind || "").toUpperCase();
  const payFrom = String(params.payFromAccountId || "").trim();
  const set = (name, value) => {
    if (cols[name] && value !== undefined) sheet.getRange(rowNumber, cols[name]).setValue(value);
  };

  let billId;
  if (rowNumber === -1) {
    billId = generateRecurringBillId(mode);
    const newRow = new Array(sheet.getLastColumn()).fill("");
    newRow[cols["Bill ID"] - 1] = billId;
    sheet.appendRow(newRow);
    rowNumber = sheet.getLastRow();
    set("Bill Name", sheetText(params.billName || (accountName + " payment")));
    set("Active", true);
  } else {
    billId = String(values[rowNumber - 1][col("Bill ID")]).trim();
    if (params.billName) set("Bill Name", sheetText(params.billName));
  }

  set("Commitment Type", "DEBT");
  set("Budget Type", "Debt");
  if (params.category !== undefined && String(params.category).trim()) {
    set("Budget Position", sheetText(String(params.category).trim()));
  }
  if (kind) set("Amount Type", kind === "CARD" ? "Statement" : "Fixed");
  const amount = Number(params.billAmount);
  if (params.billAmount !== undefined && params.billAmount !== "" && isFinite(amount) && amount >= 0) {
    set("Default Amount", Math.round(amount * 100) / 100);
  }
  const dueDay = Math.floor(Number(params.dueDay));
  if (dueDay >= 1 && dueDay <= 31) set("Due Day", dueDay);
  if (payFrom) {
    set("Account", getAccountNameById(payFrom, mode));
    set("Account ID", payFrom);
  }
  set("Transfer To Account", sheetText(accountName));
  set("Transfer To Account ID", accountId);

  return billId;
}

// "Bill arrived": this month's real amount for a bill that
// changes (Meralco), kept with the due date it is for. A blank
// amount clears it.
function saveBillArrived(params) {
  const mode = params.mode;
  const billId = String(params.billId || "").trim();
  if (!billId) return { success: false, error: "Missing Bill ID" };

  const sheet = ensureSheetWithHeaders(SHEET_RECURRING, BILL_EXTRA_COLUMNS, mode);
  const cols = getColumnIndexMap(SHEET_RECURRING, mode);
  const values = sheet.getDataRange().getValues();
  const idCol = cols["Bill ID"] - 1;

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idCol]).trim() !== billId) continue;
    const text = String(params.amount === undefined ? "" : params.amount).trim();
    const amount = Number(text);
    if (text !== "" && !(isFinite(amount) && amount > 0 && amount < 1e9)) {
      return { success: false, error: "Enter an amount above zero." };
    }
    const due = String(params.dueDate || "").trim();
    sheet.getRange(i + 1, cols["Billed Amount"]).setValue(text === "" ? "" : Math.round(amount * 100) / 100);
    sheet.getRange(i + 1, cols["Billed Due Date"]).setValue(
        text === "" || !/^\d{4}-\d{2}-\d{2}$/.test(due) ? "" : "'" + due
    );
    return { success: true, billId: billId };
  }
  return { success: false, error: "Bill not found" };
}

function getRecurringBills(mode)
{
    return getSheetObjects(SHEET_RECURRING, mode)
        .map(row => ({
            billId: row["Bill ID"] || "",
            billName: row["Bill Name"] || "",
            commitmentType:
                row["Commitment Type"] || "BILL",
            budgetType:
                row["Budget Type"] || "",
            budgetPosition:
                row["Budget Position"] || "",
            amountType:
                row["Amount Type"] || "",
            defaultAmount:
                Number(row["Default Amount"] || 0),
            dueDay:
                Number(row["Due Day"] || 0),

            account:
                row["Account"] || "",

            accountId:
                row["Account ID"] || "",

            transferToAccount:
                row["Transfer To Account"] || "",

            transferToAccountId:
                row["Transfer To Account ID"] || "",

            billedAmount:
                row["Billed Amount"] === "" || row["Billed Amount"] === undefined
                    ? null
                    : Number(row["Billed Amount"]),

            billedDueDate:
                debtDateText(row["Billed Due Date"]),

            active:
                row["Active"]
        }));
}

// Records one bill payment as activity.
// Optional from the app:
//   amount  what you actually paid (a changing bill like Meralco);
//           otherwise the bill's usual amount
//   date    the day you paid (yyyy-MM-dd); otherwise today
//   id      an ID made on the phone, so sending it twice adds it once
// The same bill recorded twice on the same day (a double tap, or a
// retry after a dropped connection) is saved once.
function generateSingleBill(params)
{
    const mode = params.mode;
    const billId = String(params.billId || "").trim();

    const bill = getRecurringBills(mode)
        .find(b => String(b.billId).trim() === billId);

    if (!bill)
    {
        throw new Error(
            "Bill not found: " + billId
        );
    }

    const paidAmount = Number(params.amount);
    const amount =
        params.amount !== undefined && params.amount !== "" &&
        isFinite(paidAmount) && paidAmount > 0 && paidAmount < 1e9
            ? Math.round(paidAmount * 100) / 100
            : bill.defaultAmount;

    const today = Utilities.formatDate(
        new Date(),
        Session.getScriptTimeZone(),
        "yyyy-MM-dd"
    );
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(params.date || ""))
        ? String(params.date)
        : today;

    const alreadyToday = getTransactions(mode).find(tx =>
        String(tx.recurringBillId).trim() === billId &&
        billDayKey(tx.Date) === date
    );

    if (alreadyToday && params.again !== "1")
    {
        return {
            success: true,
            alreadySaved: true,
            id: alreadyToday.transactionId
        };
    }

    let transferToAccount = "";
    let transferToAccountId = "";

    // Debt commitments should reduce a liability account
    if (bill.commitmentType === "DEBT")
    {
        // A debt's own payment bill names the debt it pays;
        // older bills are matched by category, as before.
        const accounts = getAccounts(mode);
        const liabilityAccount =
            (bill.transferToAccountId &&
                accounts.find(a => a.accountId === bill.transferToAccountId)) ||
            accounts
                .find(a =>
                    a.assetClass === bill.budgetPosition
                );

        if (liabilityAccount)
        {
            transferToAccount =
                liabilityAccount.accountName || "";

            transferToAccountId =
                liabilityAccount.accountId || "";
        }
    }

    // A split loan payment: the interest part is an expense, the
    // rest lowers the loan. The app works the interest out from
    // the loan's rate and balance and sends it.
    const interestValue = Number(params.interest);
    const interest =
        transferToAccountId && isFinite(interestValue) && interestValue > 0 && interestValue < amount
            ? Math.round(interestValue * 100) / 100
            : 0;

    if (interest > 0)
    {
        addTransaction({
            mode: mode,
            date: date,
            amount: interest,
            details: bill.billName + " interest",
            account: bill.accountId,
            budgetType: "Expense",
            budgetPosition: String(params.interestCategory || "Interest and Fees"),
            recurringBillId: bill.billId
        });
    }

    const saved = JSON.parse(addTransaction({
        mode: mode,
        id: params.id,
        date: date,
        amount: Math.round((amount - interest) * 100) / 100,
        details: bill.billName,
        account: bill.accountId,
        budgetType: bill.budgetType,
        budgetPosition: bill.budgetPosition,
        transferToAccount: transferToAccount,
        transferToAccountId: transferToAccountId,
        recurringBillId: bill.billId
    }).getContent());

    return {
        success: saved.success !== false,
        id: saved.id,
        amount: amount
    };
}

// A sheet date (a Date, or text) as yyyy-MM-dd, for comparing days.
function billDayKey(value) {
    if (value instanceof Date || Object.prototype.toString.call(value) === "[object Date]") {
        return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
    }
    return String(value || "").trim().slice(0, 10);
}


/* ===================================================
    3a. ADVISOR MEMORY
    Every advisor recommendation, its execution state, and
    the measured change in wealth after it was acted on.
=================================================== */

// Creates the AdvisorMemory tab (with headers) when it is missing,
// and adds any missing header columns to an existing tab.
// Existing columns and rows are never moved or renamed.
function ensureAdvisorMemorySheet(mode) {
  return ensureSheetWithHeaders(
      SHEET_ADVISOR_MEMORY,
      ADVISOR_MEMORY_HEADERS,
      mode
  );
}

// Run once from the Apps Script editor to add the new columns in
// both spreadsheets right away (optional: the app also does it
// on first load in each mode).
function setupAdvisorMemorySheets() {
  ensureAdvisorMemorySheet("TEST");
  ensureAdvisorMemorySheet("PERSONAL");
}

function parseAdvisorJsonObject(value) {

  if (value && typeof value === "object" && !(value instanceof Date)) {
    return value;
  }

  try {

    const parsed =
        JSON.parse(value || "null");

    return parsed && typeof parsed === "object"
        ? parsed
        : null;

  } catch (err) {

    return null;
  }
}

function advisorDateToString(value) {

  if (value instanceof Date) {
    return value.toISOString();
  }

  return String(value || "");
}

function advisorNumberOrNull(value) {

  if (value === "" || value === null || value === undefined) {
    return null;
  }

  const number = Number(value);

  return isNaN(number) ? null : number;
}

function advisorMemoryFromRow(row) {

  return {

    recommendationId:
        String(row["Recommendation ID"] || ""),

    createdDate:
        advisorDateToString(row["Created Date"]),

    recommendation:
        String(row["Recommendation"] || ""),

    confidence:
        Number(row["Confidence"] || 0),

    status:
        String(
            row["Status"] ||
            ADVISOR_MEMORY_STATUS.PENDING
        ),

    outcome:
        String(row["Outcome"] || ""),

    recommendationType:
        String(row["Recommendation Type"] || ""),

    reason:
        String(row["Reason"] || ""),

    priorityRank:
        Number(row["Priority Rank"] || 0),

    statusDate:
        advisorDateToString(row["Status Date"]),

    completedVia:
        String(row["Completed Via"] || ""),

    baselineSnapshot:
        parseAdvisorJsonObject(row["Baseline Snapshot"]),

    outcomeMetric:
        String(row["Outcome Metric"] || ""),

    outcomeSnapshot:
        parseAdvisorJsonObject(row["Outcome Snapshot"]),

    measuredDate:
        advisorDateToString(row["Measured Date"]),

    metricChange:
        advisorNumberOrNull(row["Metric Change"]),

    wealthImpact:
        advisorNumberOrNull(row["Wealth Impact"]),

    outcomeResult:
        String(row["Outcome Result"] || "")
  };
}

function getAdvisorMemory(mode) {

    ensureAdvisorMemorySheet(mode);

    return getSheetObjects(
        SHEET_ADVISOR_MEMORY,
        mode
    )
    .filter(row => row["Recommendation ID"])
    .map(advisorMemoryFromRow);
}

// Reads every AdvisorMemory row with its sheet row number.
function readAdvisorMemoryRows(sheet, cols) {

  const values =
      sheet.getDataRange().getValues();

  const rows = [];

  for (let i = 1; i < values.length; i++) {

    const row = {};

    Object.keys(cols).forEach(header => {
      row[header] = values[i][cols[header] - 1];
    });

    if (!row["Recommendation ID"]) continue;

    rows.push({ rowNumber: i + 1, row: row });
  }

  return rows;
}

function writeAdvisorMemoryRow(sheet, cols, rowNumber, record) {

  const row =
      new Array(sheet.getLastColumn()).fill("");

  Object.keys(record).forEach(header => {
    if (cols[header]) {
      row[cols[header] - 1] = record[header];
    }
  });

  ADVISOR_MEMORY_TEXT_COLUMNS.forEach(header => {
    if (cols[header]) {
      sheet
          .getRange(rowNumber, cols[header])
          .setNumberFormat("@");
    }
  });

  sheet
      .getRange(rowNumber, 1, 1, row.length)
      .setValues([row]);
}

// Older single-recommendation save (kept so an older copy of the
// website keeps working against this Code.gs).
function addAdvisorMemory(data) {

    const sheet =
        ensureAdvisorMemorySheet(data.mode);

    const cols =
        getColumnIndexMap(
            SHEET_ADVISOR_MEMORY,
            data.mode
        );

    writeAdvisorMemoryRow(
        sheet,
        cols,
        sheet.getLastRow() + 1,
        {
          "Recommendation ID": generatePrefixedId("ADV"),
          "Created Date": new Date(),
          "Recommendation": data.recommendation || "",
          "Confidence": Number(data.confidence || 0),
          "Status": ADVISOR_MEMORY_STATUS.PENDING,
          "Outcome": ""
        }
    );

    return createJsonResponse({
        success: true
    });
}

// Saves every current recommendation in one call, each with the
// same baseline snapshot of wealth metrics.
//
// A recommendation is skipped when the same recommendation type
// (or, for rows saved before types existed, the same text) is
// still PENDING, or was saved less than repeatAfterDays ago.
// repeatAfterDays comes from the website's CONFIG.advisor.memory.
function saveAdvisorRecommendations(params) {

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const recommendations =
        parseMonthlyPlanJson(params.recommendations);

    const baselineSnapshot =
        parseAdvisorJsonObject(params.baselineSnapshot);

    const repeatAfterDays =
        Math.max(0, Number(params.repeatAfterDays || 0));

    const sheet =
        ensureAdvisorMemorySheet(params.mode);

    const cols =
        getColumnIndexMap(
            SHEET_ADVISOR_MEMORY,
            params.mode
        );

    const existing =
        readAdvisorMemoryRows(sheet, cols)
          .map(item => item.row);

    const now = new Date();

    const repeatAfterMs =
        repeatAfterDays * 24 * 60 * 60 * 1000;

    const created = [];

    recommendations.forEach((rec, index) => {

      const type =
          String(rec.type || "").trim();

      const title =
          String(rec.title || "").trim();

      if (!type || !title) return;

      const blocked =
          existing.some(row => {

            const rowType =
                String(row["Recommendation Type"] || "").trim();

            const sameRecommendation =
                rowType
                  ? rowType === type
                  : String(row["Recommendation"] || "").trim() === title;

            if (!sameRecommendation) return false;

            const status =
                String(row["Status"] || ADVISOR_MEMORY_STATUS.PENDING);

            if (status === ADVISOR_MEMORY_STATUS.PENDING) {
              return true;
            }

            const createdDate =
                row["Created Date"] instanceof Date
                  ? row["Created Date"]
                  : new Date(row["Created Date"]);

            return (
              !isNaN(createdDate.getTime()) &&
              now.getTime() - createdDate.getTime() < repeatAfterMs
            );
          });

      if (blocked) return;

      const record = {
        "Recommendation ID": generatePrefixedId("ADV"),
        "Created Date": now,
        "Recommendation": title,
        "Confidence": Number(rec.confidence || 0),
        "Status": ADVISOR_MEMORY_STATUS.PENDING,
        "Outcome": "",
        "Recommendation Type": type,
        "Reason": String(rec.reason || ""),
        "Priority Rank": Number(rec.rank || index + 1),
        "Status Date": "",
        "Completed Via": "",
        "Baseline Snapshot":
            baselineSnapshot ? JSON.stringify(baselineSnapshot) : "",
        "Outcome Metric": String(rec.outcomeMetric || ""),
        "Outcome Snapshot": "",
        "Measured Date": "",
        "Metric Change": "",
        "Wealth Impact": "",
        "Outcome Result": ""
      };

      writeAdvisorMemoryRow(
          sheet,
          cols,
          sheet.getLastRow() + 1,
          record
      );

      existing.push(record);
      created.push(advisorMemoryFromRow(record));
    });

    return {
      success: true,
      created: created
    };

  } finally {
    lock.releaseLock();
  }
}

// Sets a recommendation's status (COMPLETED / DEFERRED / IGNORED /
// PENDING) and stamps Status Date, which starts the measurement
// window. completedVia is MANUAL or MONTHLY_PLAN.
function updateAdvisorMemory(data) {

    const sheet =
        ensureAdvisorMemorySheet(data.mode);

    const cols =
        getColumnIndexMap(
            SHEET_ADVISOR_MEMORY,
            data.mode
        );

    const status =
        String(data.status || "").trim();

    if (!ADVISOR_MEMORY_STATUS[status]) {

      return createJsonResponse({
          success: false,
          error: "Unknown status: " + status
      });
    }

    const found =
        readAdvisorMemoryRows(sheet, cols)
          .find(item =>
              String(item.row["Recommendation ID"]).trim() ===
              String(data.recommendationId).trim()
          );

    if (!found) {

      return createJsonResponse({
          success: false,
          error: "Recommendation not found"
      });
    }

    const statusDate =
        status === ADVISOR_MEMORY_STATUS.PENDING
          ? ""
          : new Date();

    sheet
        .getRange(found.rowNumber, cols["Status"])
        .setValue(status);

    sheet
        .getRange(found.rowNumber, cols["Status Date"])
        .setValue(statusDate);

    const completedVia =
        status === ADVISOR_MEMORY_STATUS.COMPLETED
          ? String(data.completedVia || "MANUAL")
          : "";

    sheet
        .getRange(found.rowNumber, cols["Completed Via"])
        .setValue(completedVia);

    if (data.outcome && data.outcome !== "undefined") {

      sheet
          .getRange(found.rowNumber, cols["Outcome"])
          .setValue(data.outcome);

      found.row["Outcome"] = data.outcome;
    }

    found.row["Status"] = status;
    found.row["Status Date"] = statusDate;
    found.row["Completed Via"] = completedVia;

    return createJsonResponse({
        success: true,
        record: advisorMemoryFromRow(found.row)
    });
}

// Stores measured outcomes. Each outcome is written once: a row
// that already has a Measured Date is left as it is.
function recordAdvisorOutcomes(params) {

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const outcomes =
        parseMonthlyPlanJson(params.outcomes);

    const sheet =
        ensureAdvisorMemorySheet(params.mode);

    const cols =
        getColumnIndexMap(
            SHEET_ADVISOR_MEMORY,
            params.mode
        );

    const rows =
        readAdvisorMemoryRows(sheet, cols);

    const updated = [];

    outcomes.forEach(outcome => {

      const found =
          rows.find(item =>
              String(item.row["Recommendation ID"]).trim() ===
              String(outcome.recommendationId || "").trim()
          );

      if (!found || found.row["Measured Date"]) return;

      const values = {
        "Outcome": String(outcome.outcome || ""),
        "Outcome Metric": String(outcome.outcomeMetric || ""),
        "Outcome Snapshot":
            outcome.outcomeSnapshot
              ? JSON.stringify(outcome.outcomeSnapshot)
              : "",
        "Measured Date": new Date(),
        "Metric Change": Number(outcome.metricChange || 0),
        "Wealth Impact": Number(outcome.wealthImpact || 0),
        "Outcome Result": String(outcome.outcomeResult || "")
      };

      Object.keys(values).forEach(header => {

        if (ADVISOR_MEMORY_TEXT_COLUMNS.indexOf(header) !== -1) {
          sheet
              .getRange(found.rowNumber, cols[header])
              .setNumberFormat("@");
        }

        sheet
            .getRange(found.rowNumber, cols[header])
            .setValue(values[header]);

        found.row[header] = values[header];
      });

      updated.push(advisorMemoryFromRow(found.row));
    });

    return {
      success: true,
      updated: updated
    };

  } finally {
    lock.releaseLock();
  }
}

/* ===================================================
    3b. MONTHLY WEALTH PLANS
    One saved plan per financial month, with step progress.
=================================================== */

// Creates a tab (with headers) when it is missing, and adds any
// missing header columns to the right of an existing tab.
function ensureSheetWithHeaders(sheetName, headers, mode) {

  const spreadsheet =
      getSpreadsheet(mode);

  let sheet =
      spreadsheet.getSheetByName(
          sheetName
      );

  if (!sheet) {

    sheet =
        spreadsheet.insertSheet(
            sheetName
        );
  }

  const lastColumn =
      sheet.getLastColumn();

  const existing =
      lastColumn > 0
        ? sheet
            .getRange(1, 1, 1, lastColumn)
            .getValues()[0]
            .map(h => String(h).trim())
        : [];

  const missing =
      headers.filter(
          h => existing.indexOf(h) === -1
      );

  if (missing.length) {

    const startColumn =
        existing.filter(Boolean).length
          ? lastColumn + 1
          : 1;

    sheet
        .getRange(1, startColumn, 1, missing.length)
        .setValues([missing])
        .setFontWeight("bold");

    sheet.setFrozenRows(1);
  }

  return sheet;
}

// Creates the MonthlyPlans tab (with headers) when it is missing,
// and adds any missing header columns to an existing tab.
function ensureMonthlyPlanSheet(mode) {
  return ensureSheetWithHeaders(
      SHEET_MONTHLY_PLANS,
      MONTHLY_PLAN_HEADERS,
      mode
  );
}

// Run once from the Apps Script editor to create the tab in
// both spreadsheets right away (optional: the app also creates
// it on first load in each mode).
function setupMonthlyPlanSheets() {
  ensureMonthlyPlanSheet("TEST");
  ensureMonthlyPlanSheet("PERSONAL");
}

function parseMonthlyPlanJson(value) {

  if (Array.isArray(value)) return value;

  try {

    const parsed =
        JSON.parse(value || "[]");

    return Array.isArray(parsed)
        ? parsed
        : [];

  } catch (err) {

    return [];
  }
}

// Sheets can turn "Nov" into a date; read it back as "Nov".
function normalizeFinancialMonth(value) {

  if (value instanceof Date) {

    return Utilities.formatDate(
        value,
        Session.getScriptTimeZone(),
        "MMM"
    );
  }

  return String(value || "").trim();
}

function monthlyPlanFromRow(row) {

  const steps =
      parseMonthlyPlanJson(
          row["Execution Steps"]
      );

  return {

    planId:
        String(row["Plan ID"] || ""),

    createdDate:
        row["Created Date"] instanceof Date
          ? row["Created Date"].toISOString()
          : String(row["Created Date"] || ""),

    financialMonth:
        normalizeFinancialMonth(
            row["Financial Month"]
        ),

    financialYear:
        Number(row["Financial Year"] || 0),

    primaryAction:
        String(row["Primary Action"] || ""),

    secondaryAction:
        String(row["Secondary Action"] || ""),

    wealthImpact:
        Number(row["Wealth Impact"] || 0),

    advisorReason:
        String(row["Advisor Reason"] || ""),

    status:
        String(
            row["Status"] ||
            MONTHLY_PLAN_STATUS.ACTIVE
        ),

    confidence:
        Number(row["Confidence"] || 0),

    risk:
        String(row["Risk"] || ""),

    wealthImpactNarrative:
        String(row["Wealth Impact Narrative"] || ""),

    alternatives:
        parseMonthlyPlanJson(
            row["Alternatives"]
        ),

    executionSteps:
        steps,

    completedSteps:
        Number(row["Completed Steps"] || 0),

    totalSteps:
        Number(
            row["Total Steps"] ||
            steps.length
        )
  };
}

function getMonthlyPlans(mode) {

  ensureMonthlyPlanSheet(mode);

  return getSheetObjects(
      SHEET_MONTHLY_PLANS,
      mode
  )
  .filter(row => row["Plan ID"])
  .map(monthlyPlanFromRow);
}

// Status follows step progress:
// none done -> ACTIVE, some done -> IN_PROGRESS, all done -> COMPLETED.
function deriveMonthlyPlanStatus(steps) {

  const total = steps.length;

  const done =
      steps.filter(s => s.completed === true).length;

  if (total > 0 && done === total) {
    return MONTHLY_PLAN_STATUS.COMPLETED;
  }

  if (done > 0) {
    return MONTHLY_PLAN_STATUS.IN_PROGRESS;
  }

  return MONTHLY_PLAN_STATUS.ACTIVE;
}

function findMonthlyPlanRow(values, cols, matcher) {

  for (let i = 1; i < values.length; i++) {

    const row = {};

    MONTHLY_PLAN_HEADERS.forEach(h => {
      row[h] = values[i][cols[h] - 1];
    });

    if (matcher(row)) {
      return { rowNumber: i + 1, row: row };
    }
  }

  return null;
}

// Saves this month's plan once. If a plan already exists for the
// same month and year, nothing is overwritten and the saved plan
// is returned, so every device sees the same plan.
function saveMonthlyPlan(params) {

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const plan =
        JSON.parse(params.plan || "{}");

    const month =
        String(plan.financialMonth || "").trim();

    const year =
        Number(plan.financialYear || 0);

    if (!month || !year) {

      return {
        success: false,
        error: "Plan needs a financial month and year"
      };
    }

    const sheet =
        ensureMonthlyPlanSheet(params.mode);

    const cols =
        getColumnIndexMap(
            SHEET_MONTHLY_PLANS,
            params.mode
        );

    const values =
        sheet.getDataRange().getValues();

    const existing =
        findMonthlyPlanRow(
            values,
            cols,
            row =>
              normalizeFinancialMonth(row["Financial Month"]) === month &&
              Number(row["Financial Year"]) === year
        );

    if (existing) {

      return {
        success: true,
        created: false,
        plan: monthlyPlanFromRow(existing.row)
      };
    }

    const steps =
        parseMonthlyPlanJson(plan.executionSteps)
          .map(step => ({
            id: String(step.id),
            label: String(step.label || ""),
            completed: step.completed === true
          }));

    const record = {
      "Plan ID": "PLAN_" + year + "_" + month.toUpperCase(),
      "Created Date": new Date(),
      "Financial Month": month,
      "Financial Year": year,
      "Primary Action": plan.primaryAction || "",
      "Secondary Action": plan.secondaryAction || "",
      "Wealth Impact": Number(plan.wealthImpact || 0),
      "Advisor Reason": plan.advisorReason || "",
      "Status": deriveMonthlyPlanStatus(steps),
      "Confidence": Number(plan.confidence || 0),
      "Risk": plan.risk || "",
      "Wealth Impact Narrative": plan.wealthImpactNarrative || "",
      "Alternatives": JSON.stringify(
          parseMonthlyPlanJson(plan.alternatives)
      ),
      "Execution Steps": JSON.stringify(steps),
      "Completed Steps":
          steps.filter(s => s.completed).length,
      "Total Steps": steps.length
    };

    const row =
        new Array(sheet.getLastColumn()).fill("");

    MONTHLY_PLAN_HEADERS.forEach(h => {
      row[cols[h] - 1] = record[h];
    });

    const rowNumber =
        sheet.getLastRow() + 1;

    MONTHLY_PLAN_TEXT_COLUMNS.forEach(h => {
      sheet
          .getRange(rowNumber, cols[h])
          .setNumberFormat("@");
    });

    sheet
        .getRange(rowNumber, 1, 1, row.length)
        .setValues([row]);

    return {
      success: true,
      created: true,
      plan: monthlyPlanFromRow(record)
    };

  } finally {
    lock.releaseLock();
  }
}

// Ticks or unticks one step, then updates Completed Steps and Status.
function updateMonthlyPlanStep(params) {

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {

    const sheet =
        ensureMonthlyPlanSheet(params.mode);

    const cols =
        getColumnIndexMap(
            SHEET_MONTHLY_PLANS,
            params.mode
        );

    const values =
        sheet.getDataRange().getValues();

    const found =
        findMonthlyPlanRow(
            values,
            cols,
            row =>
              String(row["Plan ID"]).trim() ===
              String(params.planId || "").trim()
        );

    if (!found) {

      return {
        success: false,
        error: "Monthly plan not found"
      };
    }

    const steps =
        parseMonthlyPlanJson(
            found.row["Execution Steps"]
        );

    const step =
        steps.find(s =>
            String(s.id) === String(params.stepId)
        );

    if (!step) {

      return {
        success: false,
        error: "Plan step not found"
      };
    }

    step.completed =
        String(params.completed) === "true";

    const completedSteps =
        steps.filter(s => s.completed === true).length;

    const status =
        deriveMonthlyPlanStatus(steps);

    sheet
        .getRange(found.rowNumber, cols["Execution Steps"])
        .setValue(JSON.stringify(steps));

    sheet
        .getRange(found.rowNumber, cols["Completed Steps"])
        .setValue(completedSteps);

    sheet
        .getRange(found.rowNumber, cols["Total Steps"])
        .setValue(steps.length);

    sheet
        .getRange(found.rowNumber, cols["Status"])
        .setValue(status);

    found.row["Execution Steps"] = steps;
    found.row["Completed Steps"] = completedSteps;
    found.row["Total Steps"] = steps.length;
    found.row["Status"] = status;

    return {
      success: true,
      plan: monthlyPlanFromRow(found.row)
    };

  } finally {
    lock.releaseLock();
  }
}

/* ===================================================
    4. WRITE & UPDATE OPERATIONS
=================================================== */
function addTransaction(data) {

  const sheet =
      getModeSheet(
          SHEET_TRANSACTIONS,
          data.mode
      );
  if (!sheet) return createJsonResponse({ success: false, error: "Sheet not found" });

  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    return createJsonResponse({ success: false, error: "Sheet is empty or missing headers." });
  }

  const cols =
      getColumnIndexMap(
          SHEET_TRANSACTIONS,
          data.mode
      );

  // The app makes the ID on the phone (so an activity added
  // offline keeps it). Sending the same activity twice, for
  // example a retry after the connection dropped, finds it
  // already saved instead of adding it again.
  const clientId = String(data.id || "").trim();
  const id = /^[A-Za-z0-9-]{8,64}$/.test(clientId) ? clientId : generateUUID();

  if (clientId === id && cols["Transaction ID"] && sheet.getLastRow() > 1) {
    const savedIds = sheet
      .getRange(2, cols["Transaction ID"], sheet.getLastRow() - 1, 1)
      .getValues();
    if (savedIds.some(row => String(row[0]).trim() === id)) {
      return createJsonResponse({ success: true, id: id, alreadySaved: true });
    }
  }
  
  const newRow = new Array(lastCol).fill("");

  const txDate = data.date || data.Date || new Date();
  const txAmount = data.amount !== undefined ? data.amount : (data.Amount !== undefined ? data.Amount : 0);
  const txDetails = data.details || data.Details || "";
  const txBudgetType = data.budgetType || data["Budget Type"] || "";
  const txBudgetPosition = data.budgetPosition || data["Budget Position"] || "";
  const txRecurringBillId = data.recurringBillId || data["Recurring Bill ID"] || "";
  const txAccountId =
      data.account || data.Account || "";

  const txAccountName =
      getAccountNameById(
          txAccountId,
          data.mode
      );

  const txTransferToId =
    data.transferToAccountId ||
    data.transferToAccount ||
    data["Transfer To Account ID"] ||
    data["Transfer To Account"] ||
    "";

  const txTransferToName =
      getAccountNameById(
          txTransferToId,
          data.mode
      );

  if (cols["Transaction ID"]) newRow[cols["Transaction ID"] - 1] = id;
  if (cols["Date"]) newRow[cols["Date"] - 1] = txDate;
  if (cols["Amount"]) newRow[cols["Amount"] - 1] = txAmount;
  if (cols["Details"]) newRow[cols["Details"] - 1] = sheetText(txDetails);
  if (cols["Budget Type"]) newRow[cols["Budget Type"] - 1] = txBudgetType;
  if (cols["Budget Position"]) newRow[cols["Budget Position"] - 1] = sheetText(txBudgetPosition);
  if (cols["Recurring Bill ID"]) newRow[cols["Recurring Bill ID"] - 1] = txRecurringBillId;
  if (cols["Account"])
      newRow[cols["Account"] - 1] = txAccountName;

  if (cols["Account ID"])
      newRow[cols["Account ID"] - 1] = txAccountId;

  if (cols["Transfer To Account"])
      newRow[cols["Transfer To Account"] - 1] = txTransferToName;

  if (cols["Transfer To Account ID"])
      newRow[cols["Transfer To Account ID"] - 1] = txTransferToId;

  sheet.appendRow(newRow);
  return createJsonResponse({ success: true, id: id });
}

function updateTransaction(data) {

  const sheet =
      getModeSheet(
          SHEET_TRANSACTIONS,
          data.mode
      );
  const txAccountId =
      data.account || "";

  const txAccountName =
      getAccountNameById(
          txAccountId,
          data.mode
      );

  const txTransferToId =
      data.transferToAccount || "";

  const txTransferToName =
      getAccountNameById(
          txTransferToId,
          data.mode
      );
  if (!sheet) return createJsonResponse({ success: false, error: "Sheet not found" });

  if (!data.id) {
    return createJsonResponse({ success: false, error: "Missing Transaction ID" });
  }

  const cols =
      getColumnIndexMap(
          SHEET_TRANSACTIONS,
          data.mode
      );
  const idColIndex = cols["Transaction ID"] - 1;

  if (idColIndex === undefined || idColIndex < 0) {
    return createJsonResponse({ success: false, error: "'Transaction ID' column not found in sheet" });
  }

  const values = sheet.getDataRange().getValues();
  const searchId = String(data.id).trim();

  let rowIndexToUpdate = -1;
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]).trim() === searchId) {
      rowIndexToUpdate = i + 1;
      break;
    }
  }

  if (rowIndexToUpdate === -1) {
    return createJsonResponse({ success: false, error: "Transaction ID not found: " + searchId });
  }

  if (cols["Date"]) sheet.getRange(rowIndexToUpdate, cols["Date"]).setValue(data.date);
  if (cols["Amount"]) sheet.getRange(rowIndexToUpdate, cols["Amount"]).setValue(data.amount);
  if (cols["Details"]) sheet.getRange(rowIndexToUpdate, cols["Details"]).setValue(sheetText(data.details));
  if (cols["Budget Type"]) sheet.getRange(rowIndexToUpdate, cols["Budget Type"]).setValue(data.budgetType);
  if (cols["Budget Position"]) sheet.getRange(rowIndexToUpdate, cols["Budget Position"]).setValue(sheetText(data.budgetPosition));
  if (cols["Account"])
      sheet.getRange(
          rowIndexToUpdate,
          cols["Account"]
      ).setValue(txAccountName);

  if (cols["Account ID"])
      sheet.getRange(
          rowIndexToUpdate,
          cols["Account ID"]
      ).setValue(txAccountId);

  if (cols["Transfer To Account"])
      sheet.getRange(
          rowIndexToUpdate,
          cols["Transfer To Account"]
      ).setValue(txTransferToName);

  if (cols["Transfer To Account ID"])
      sheet.getRange(
          rowIndexToUpdate,
          cols["Transfer To Account ID"]
      ).setValue(txTransferToId);

  return createJsonResponse({ success: true });
}

function deleteTransaction(data) {

  const sheet =
      getModeSheet(
          SHEET_TRANSACTIONS,
          data.mode
      );
  if (!sheet) return createJsonResponse({ success: false, error: "Sheet not found" });

  if (!data.id) {
    return createJsonResponse({ success: false, error: "Missing Transaction ID" });
  }

  const cols =
      getColumnIndexMap(
          SHEET_TRANSACTIONS,
          data.mode
      );
  const idColIndex = cols["Transaction ID"] - 1;

  if (idColIndex === undefined || idColIndex < 0) {
    return createJsonResponse({ success: false, error: "'Transaction ID' column not found in sheet" });
  }

  const values = sheet.getDataRange().getValues();
  const searchId = String(data.id).trim();

  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idColIndex]).trim() === searchId) {
      sheet.deleteRow(i + 1);
      return createJsonResponse({ success: true });
    }
  }

  return createJsonResponse({ success: false, error: "Transaction ID not found: " + searchId });
}


function addCategory(request) {
  const sheet =
      getModeSheet(
          SHEET_CATEGORIES,
          request.mode
      );

  const cols =
      getColumnIndexMap(
          SHEET_CATEGORIES,
          request.mode
      );

  const row = new Array(sheet.getLastColumn()).fill("");
  const categoryId = generatePrefixedId("CAT");

  row[cols["Category ID"] - 1] = categoryId;
  row[cols["Budget Type"] - 1] = request.budgetType;
  row[cols["Group"] - 1] = sheetText(request.group);
  row[cols["Category Name"] - 1] = sheetText(request.categoryName);
  const fundingSourceId =
      request.preferredFundingSource || "";

  const fundingSourceName =
      getAccountNameById(
          fundingSourceId,
          request.mode
      );

  if (cols["Preferred Funding Source"]) {
      row[cols["Preferred Funding Source"] - 1] =
          fundingSourceName;
  }

  if (cols["Preferred Funding Source ID"]) {
      row[cols["Preferred Funding Source ID"] - 1] =
          fundingSourceId;
  }

  sheet.appendRow(row);
  return createJsonResponse({ success: true });
}

function updateCategory(request) {

    const sheet =
        getModeSheet(
            SHEET_CATEGORIES,
            request.mode
        );

    const cols =
        getColumnIndexMap(
            SHEET_CATEGORIES,
            request.mode
        );

    const values =
        sheet.getDataRange().getValues();

    const idCol =
        cols["Category ID"] - 1;

    for (let i = 1; i < values.length; i++) {

        if (
            String(values[i][idCol]).trim() ===
            String(request.categoryId).trim()
        ) {

            sheet.getRange(
                i + 1,
                cols["Budget Type"]
            ).setValue(request.budgetType);

            sheet.getRange(
                i + 1,
                cols["Group"]
            ).setValue(sheetText(request.group));

            sheet.getRange(
                i + 1,
                cols["Category Name"]
            ).setValue(sheetText(request.categoryName));

            const fundingSourceId =
                request.preferredFundingSource || "";

            const fundingSourceName =
                getAccountNameById(
                    fundingSourceId,
                    request.mode
                );

            if (cols["Preferred Funding Source"]) {
                sheet.getRange(
                    i + 1,
                    cols["Preferred Funding Source"]
                ).setValue(
                    fundingSourceName
                );
            }

            if (cols["Preferred Funding Source ID"]) {
                sheet.getRange(
                    i + 1,
                    cols["Preferred Funding Source ID"]
                ).setValue(
                    fundingSourceId
                );
            }

            return createJsonResponse({
                success: true
            });
        }
    }

    return createJsonResponse({
        success: false,
        error: "Category not found"
    });
}

function checkCategoryDependencies(
    categoryName,
    mode
) {

    let transactionCount = 0;
    let recurringBillCount = 0;

    const transactions =
        getTransactions(mode);

    transactionCount =
        transactions.filter(tx =>
            String(
                tx["Budget Position"] ||
                tx.budgetPosition ||
                ""
            ).trim() ===
            String(categoryName).trim()
        ).length;

    const bills =
        getRecurringBills(mode);

    recurringBillCount =
        bills.filter(bill =>
            String(
                bill.budgetPosition || ""
            ).trim() ===
            String(categoryName).trim()
        ).length;

    return {
        hasDependencies:
            transactionCount > 0 ||
            recurringBillCount > 0,
        transactionCount,
        recurringBillCount
    };
}

function deleteCategory(request) {

    const categoryId =
        request.categoryId;

    if (!categoryId) {
        return createJsonResponse({
            success: false,
            message:
                "Category ID required"
        });
    }

    const categorySheet =
        getModeSheet(
            SHEET_CATEGORIES,
            request.mode
        );

    if (!categorySheet) {
        return createJsonResponse({
            success: false,
            message:
                "Categories sheet not found"
        });
    }

    const cols =
        getColumnIndexMap(
            SHEET_CATEGORIES,
            request.mode
        );

    const catData =
        categorySheet
            .getDataRange()
            .getValues();

    const idCol =
        cols["Category ID"] - 1;

    const nameCol =
        cols["Category Name"] - 1;

    let categoryName = "";

    for (
        let i = 1;
        i < catData.length;
        i++
    ) {

        if (
            String(
                catData[i][idCol]
            ).trim() ===
            String(categoryId).trim()
        ) {

            categoryName =
                catData[i][nameCol];

            break;
        }
    }

    if (!categoryName) {

        return createJsonResponse({
            success: false,
            message:
                "Category not found"
        });

    }

    const dependencies =
        checkCategoryDependencies(
            categoryName,
            request.mode
        );

    if (
        dependencies.hasDependencies
    ) {

        return createJsonResponse({
            success: false,
            requiresConfirmation: true,
            message:
                `Category is used by ${
                    dependencies.transactionCount
                } transaction(s) and ${
                    dependencies.recurringBillCount
                } recurring bill(s).`,
            dependencies
        });

    }

    const header =
        catData[0];

    const filtered =
        catData
            .slice(1)
            .filter(row =>
                row[idCol] !==
                categoryId
            );

    const updated = [
        header,
        ...filtered
    ];

    categorySheet.clearContents();

    categorySheet
        .getRange(
            1,
            1,
            updated.length,
            updated[0].length
        )
        .setValues(updated);

    return createJsonResponse({
        success: true
    });
}

// Recurring bill IDs are RB001, RB002, ... Bills are deleted
// outright, so the next number also looks at the Recurring Bill
// ID on existing transactions. Otherwise deleting the newest bill
// would hand its number to the next new bill, and that bill would
// inherit the old bill's generated transactions.
function generateRecurringBillId(mode) {

    const usedIds =
        getRecurringBills(mode)
            .map(bill => bill.billId)
            .concat(
                getTransactions(mode)
                    .map(tx => tx.recurringBillId)
            );

    let highest = 0;

    usedIds.forEach(billId => {

        const match =
            String(billId || "")
                .trim()
                .match(/^RB(\d+)$/);

        if (match) {

            highest = Math.max(
                highest,
                Number(match[1])
            );
        }
    });

    return `RB${String(
        highest + 1
    ).padStart(3, "0")}`;
}

function addRecurringBill(params) {
  const sheet =
      getModeSheet(
          SHEET_RECURRING,
          params.mode
      );

  const cols =
      getColumnIndexMap(
          SHEET_RECURRING,
          params.mode
      );

  const row = new Array(sheet.getLastColumn()).fill("");
  const billId =
    generateRecurringBillId(
        params.mode
    );

  row[cols["Bill ID"] - 1] = billId;
  row[cols["Bill Name"] - 1] = sheetText(params.billName);
    if (cols["Commitment Type"]) {
        row[cols["Commitment Type"] - 1] =
            params.commitmentType || "BILL";
    }
  row[cols["Budget Type"] - 1] = params.budgetType;
  row[cols["Budget Position"] - 1] = params.budgetPosition;
  row[cols["Amount Type"] - 1] = params.amountType;
  row[cols["Default Amount"] - 1] = Number(params.amount);
  row[cols["Due Day"] - 1] = Number(params.dueDay);
  const accountId = params.account || "";
  const accountName =
      getAccountNameById(
          accountId,
          params.mode
      );

  if (cols["Account"])
      row[cols["Account"] - 1] = accountName;

  if (cols["Account ID"])
      row[cols["Account ID"] - 1] = accountId;
  row[cols["Active"] - 1] = true;

  sheet.appendRow(row);
  return { success: true };
}

function updateRecurringBill(request) {

  if (!request.billId) {
    return {
      success: false,
      message: "Missing Bill ID"
    };
  }

  const sheet =
      getModeSheet(
          SHEET_RECURRING,
          request.mode
      );

  if (!sheet) {
    return {
      success: false,
      message: "Sheet not found"
    };
  }

  const cols =
      getColumnIndexMap(
          SHEET_RECURRING,
          request.mode
      );

  const values =
      sheet.getDataRange().getValues();

  const billIdCol =
      cols["Bill ID"] - 1;

  for (let i = 1; i < values.length; i++) {

    if (
      String(values[i][billIdCol]).trim() ===
      String(request.billId).trim()
    ) {

      const row = i + 1;

      if (cols["Bill Name"]) {
        sheet.getRange(
          row,
          cols["Bill Name"]
        ).setValue(
          sheetText(request.billName || "")
        );
      }

      if (cols["Commitment Type"]) {
        sheet.getRange(
          row,
          cols["Commitment Type"]
        ).setValue(
          request.commitmentType || "BILL"
        );
      }

      if (cols["Budget Type"]) {
        sheet.getRange(
          row,
          cols["Budget Type"]
        ).setValue(
          request.budgetType || ""
        );
      }

      if (cols["Budget Position"]) {
        sheet.getRange(
          row,
          cols["Budget Position"]
        ).setValue(
          request.budgetPosition || ""
        );
      }

      if (cols["Amount Type"]) {
        sheet.getRange(
          row,
          cols["Amount Type"]
        ).setValue(
          request.amountType || ""
        );
      }

      if (cols["Default Amount"]) {
        sheet.getRange(
          row,
          cols["Default Amount"]
        ).setValue(
          Number(request.amount || 0)
        );
      }

      if (cols["Due Day"]) {
        sheet.getRange(
          row,
          cols["Due Day"]
        ).setValue(
          Number(request.dueDay || 0)
        );
      }

      const accountId =
          request.account || "";

      const accountName =
          getAccountNameById(
              accountId,
              request.mode
          );

      if (cols["Account"]) {
        sheet.getRange(
          row,
          cols["Account"]
        ).setValue(
          accountName
        );
      }

      if (cols["Account ID"]) {
        sheet.getRange(
          row,
          cols["Account ID"]
        ).setValue(
          accountId
        );
      }

      return {
        success: true
      };
    }
  }

  return {
    success: false,
    message: "Bill not found"
  };
}

function deleteRecurringBill(request) {
  const sheet =
      getModeSheet(
          SHEET_RECURRING,
          request.mode
      );

  const cols =
      getColumnIndexMap(
          SHEET_RECURRING,
          request.mode
      );
  const data = sheet.getDataRange().getValues();

  const billIdCol = cols["Bill ID"] - 1;

  for (let i = 1; i < data.length; i++) {
    if (data[i][billIdCol] === request.billId) {
      sheet.deleteRow(i + 1);
      return { success: true };
    }
  }

  return { success: false };
}

function generateBills(mode) {

  const recurringBills =
      getRecurringBills(mode);

  const transactions =
      getTransactions(mode);

  if (!recurringBills.length) {
    return { success: true, count: 0 };
  }

  const today = new Date();
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();
  let count = 0;

  recurringBills.forEach(bill => {
    if (!bill.active) return;

    const billName = bill.billName;

    const alreadyExists =
        transactions.some(tx => {

        const txDate =
            new Date(tx.Date);

        return (
            tx.recurringBillId === bill.billId &&
            txDate.getMonth() === currentMonth &&
            txDate.getFullYear() === currentYear
        );
    });

    if (alreadyExists) return;

    addTransaction({
        mode: mode,
        date: Utilities.formatDate(
            today,
            Session.getScriptTimeZone(),
            "yyyy-MM-dd"
        ),
        amount: bill.defaultAmount,
        details: billName,
        account: bill.accountId,
        budgetType: bill.budgetType,
        budgetPosition: bill.budgetPosition,
        transferToAccount: "",
        recurringBillId: bill.billId
    });

    count++;
  });

  return { success: true, count: count };
}

function testUUIDGeneration() {
  var testId = generateUUID();
  Logger.log("Generated UUID: " + testId);
  
  // Verify it returns a non-empty string format
  if (testId && testId.length > 20) {
    Logger.log("SUCCESS: UUID generated correctly.");
  } else {
    Logger.log("FAILED: UUID issue detected.");
  }
}

/* ===================================================
    5. CORE HELPERS & UTILITIES
=================================================== */
function generateUUID() {
  return Utilities.getUuid();
}

// IDs for accounts (ACC), goals (GOAL), categories (CAT) and
// advisor memory (ADV): prefix + millisecond timestamp, the same
// format already stored in the sheets. The counter guarantees
// two IDs made in the same run never share a millisecond.
let LAST_PREFIXED_ID_TIME = 0;

function generatePrefixedId(prefix) {
  const now = Math.max(
    Date.now(),
    LAST_PREFIXED_ID_TIME + 1
  );

  LAST_PREFIXED_ID_TIME = now;

  return prefix + now;
}

function createJsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function getColumnIndexMap(
    sheetName,
    mode
) {

  const sheet =
      getModeSheet(
          sheetName,
          mode
      );

  if (!sheet) return {};

  const headers =
      sheet
          .getRange(
              1,
              1,
              1,
              sheet.getLastColumn()
          )
          .getValues()[0];

  const map = {};

  headers.forEach(
      (header, index) => {

          map[
              String(header).trim()
          ] = index + 1;

      }
  );

  return map;
}

function getSheetObjects(
    sheetName,
    mode
) {

  const sheet =
      getModeSheet(
          sheetName,
          mode
      );

  if (!sheet) return [];

  const data =
      sheet
          .getDataRange()
          .getValues();

  if (data.length <= 1)
      return [];

  const headers =
      data.shift();

  return data.map(row => {

      const obj = {};

      headers.forEach(
          (header, index) => {

              obj[
                  String(header).trim()
              ] = row[index];

          }
      );

      return obj;

  });
}

function getAccountById(
      accountId,
      mode
  ) {

  const accounts =
      getAccounts(mode);

  return accounts.find(acc =>
    String(acc.accountId).trim() ===
    String(accountId).trim()
  );
}

function getAccountNameById(accountId,mode) {
  const account = getAccountById(accountId,mode);

  return account
    ? account.accountName
    : "";
}

function getModeSheet(
    sheetName,
    mode
) {

    return getSpreadsheet(
        mode
    ).getSheetByName(
        sheetName
    );
}

function getGoalStatus(goal) {

  const current =
      Number(goal.current || 0);

  const target =
      Number(goal.target || 0);

  const status =
      String(
          goal.status || ""
      ).toUpperCase();

  if (status === "ARCHIVED") {

      return "ARCHIVED";

  }

  if (status === "GRADUATED") {

      return "GRADUATED";

  }

  if (
      target > 0 &&
      current >= target
  ) {

      return "FUNDED";

  }

  return "ACTIVE";

}


/* ===================================================
    6. WEEKLY BACKUP OF YOUR PERSONAL SHEET
    Every Sunday between 3 and 4 AM a copy of the Personal
    spreadsheet is saved in the Google Drive folder
    "Wealth Planner backups". The newest 8 copies are kept
    (two months); older ones go to the Drive bin.

    Turn it on once: in the Apps Script editor pick
    setupWeeklyBackup in the dropdown next to Debug and press
    Run. It also makes the first copy straight away.
    Run backupPersonalSheet any time for an extra copy, and
    stopWeeklyBackup to turn the weekly copy off.

    To bring a backup back: open the copy in Drive, then put
    its ID in the Script Property PERSONAL_SPREADSHEET_ID.
=================================================== */
const BACKUP_FOLDER_NAME = "Wealth Planner backups";
const BACKUP_FILE_PREFIX = "Wealth Planner backup ";
const BACKUPS_TO_KEEP = 8;

function backupPersonalSheet() {
  const spreadsheet = getSpreadsheet("PERSONAL");
  const folders = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  const folder = folders.hasNext()
    ? folders.next()
    : DriveApp.createFolder(BACKUP_FOLDER_NAME);

  const stamp = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd HH:mm"
  );
  const copy = DriveApp
    .getFileById(spreadsheet.getId())
    .makeCopy(BACKUP_FILE_PREFIX + stamp, folder);

  // Keep the newest copies, bin the rest.
  const copies = [];
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    if (file.getName().indexOf(BACKUP_FILE_PREFIX) === 0) copies.push(file);
  }
  copies
    .sort((a, b) => b.getDateCreated() - a.getDateCreated())
    .slice(BACKUPS_TO_KEEP)
    .forEach(file => file.setTrashed(true));

  const message =
    "Backup saved: \"" + copy.getName() + "\" in the Drive folder \"" +
    BACKUP_FOLDER_NAME + "\" (" + Math.min(copies.length, BACKUPS_TO_KEEP) +
    " copies kept).";
  Logger.log(message);
  return message;
}

function setupWeeklyBackup() {
  stopWeeklyBackup();
  ScriptApp.newTrigger("backupPersonalSheet")
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(3)
    .create();
  const first = backupPersonalSheet();
  const message = "Weekly backup is on (Sundays, 3 to 4 AM). " + first;
  Logger.log(message);
  return message;
}

function stopWeeklyBackup() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === "backupPersonalSheet")
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  Logger.log("Weekly backup is off. Existing copies stay in Drive.");
}

// Global entry points exposed to Apps Script UI & Execution Menu
function resetAndSeedGoldenDataset() {
  GoldenDatasetSeederModule.resetAndSeed();
}

function seedGoldenData() {
  GoldenDatasetSeederModule.seed();
}
