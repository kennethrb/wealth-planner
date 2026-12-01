// Realistic test households. Every scenario is "today" =
// 20 Nov 2026 (pay cycle 15 Nov to 14 Dec, payday on the 15th)
// unless it says otherwise. Amounts are pesos.

function account(id, name, assetClass, netWorthType, openingBalance, extra = {}) {
    return {
        accountId: id,
        accountName: name,
        name,
        type: assetClass,
        assetClass,
        netWorthType,
        openingBalance,
        currentBalance: 0,
        balance: 0,
        active: true,
        protected: false,
        minimumBalance: 0,
        ...extra
    };
}

function bill(id, name, commitmentType, budgetType, amount, dueDay, accountId = "ACC_CHK") {
    return {
        billId: id,
        billName: name,
        commitmentType,
        budgetType,
        budgetPosition: name,
        defaultAmount: amount,
        dueDay,
        accountId,
        active: true
    };
}

// Dates are stored the way Google Sheets sends them: midnight
// Manila time written as UTC (the day before, 16:00Z).
function sheetDate(y, m, d) {
    return new Date(Date.UTC(y, m - 1, d) - 8 * 3600 * 1000).toISOString();
}

let txSeq = 0;
function tx(date, amount, budgetType, accountId, extra = {}) {
    txSeq += 1;
    return {
        transactionId: `TX${txSeq}`,
        Date: date,
        Amount: amount,
        budgetType,
        "Budget Type": budgetType,
        accountId,
        Details: extra.Details || budgetType,
        ...extra
    };
}

function goal(id, name, target, current, extra = {}) {
    return {
        goalId: id,
        goal: name,
        target,
        current,
        monthlyContribution: 0,
        goalMode: "VIRTUAL",
        protectionRole: "OPTIONAL",
        goalAccountId: "",
        status: "ACTIVE",
        ...extra
    };
}

// Monthly bills used by most households: 43,000 a month of
// bills and debt, plus 10,000 of lifestyle spending.
const standardBills = () => [
    bill("BILL1", "Rent", "BILL", "Expense", 25000, 1),
    bill("BILL2", "Electricity", "BILL", "Expense", 3000, 25),
    bill("BILL3", "Car Loan", "DEBT", "Debt", 15000, 5),
    bill("BILL4", "Groceries", "LIFESTYLE", "Expense", 10000, 18)
];

// November income/spending that is already recorded.
const novemberActivity = () => [
    tx(sheetDate(2026, 11, 15), 100000, "Income", "ACC_CHK", { Details: "Salary" }),
    tx(sheetDate(2026, 11, 1), 25000, "Expense", "ACC_CHK", { Details: "Rent" }),
    tx(sheetDate(2026, 11, 5), 15000, "Debt", "ACC_CHK", { Details: "Car Loan", transferToAccountId: "ACC_CAR" }),
    tx(sheetDate(2026, 11, 18), 10000, "Expense", "ACC_CHK", { Details: "Groceries" })
];

const SCENARIOS = {

    // 1. Lots of idle cash, bills covered, no debt problems.
    //    Right answer: put spare cash to work.
    idleCash: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 600000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 400000, { protected: true }),
            account("ACC_INV", "Index Fund", "Investment", "Asset", 100000),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: novemberActivity(),
        goals: []
    }),

    // 2. Cash is below the bills due before payday.
    //    Right answer: protect cash, no investing, no spending.
    protectionGap: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 2000),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: [],
        goals: []
    }),

    // 3. A protected goal is 5,000 from done and there is
    //    plenty of spare cash. Right answer: finish the goal.
    goalNearCompletion: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 600000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 400000, { protected: true }),
            account("ACC_TRV", "Travel Fund", "Savings", "Asset", 95000),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: novemberActivity(),
        goals: [
            goal("GOAL1", "Japan Trip", 100000, 0, {
                goalMode: "PROTECTED",
                goalAccountId: "ACC_TRV",
                monthlyContribution: 5000
            })
        ]
    }),

    // 4. Spending more than earning this month.
    overspending: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 600000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 400000, { protected: true }),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: [
            tx(sheetDate(2026, 11, 15), 50000, "Income", "ACC_CHK"),
            tx(sheetDate(2026, 11, 16), 90000, "Expense", "ACC_CHK")
        ],
        goals: []
    }),

    // 5. No debt at all, plenty of cash.
    //    Right answer: never tell them to pay down debt.
    noDebt: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 900000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 400000, { protected: true })
        ],
        recurringBills: [
            bill("BILL1", "Rent", "BILL", "Expense", 25000, 1),
            bill("BILL2", "Electricity", "BILL", "Expense", 3000, 25)
        ],
        transactions: [
            tx(sheetDate(2026, 11, 15), 100000, "Income", "ACC_CHK"),
            tx(sheetDate(2026, 11, 1), 25000, "Expense", "ACC_CHK", { Details: "Rent" })
        ],
        goals: []
    }),

    // 6. Healthy but not rich: about 4 months of all commitments
    //    in cash, every bill due before payday is covered.
    fourMonthsCash: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 262000),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: novemberActivity(),
        goals: []
    }),

    // 7. Emergency fund kept in its own "protected" account.
    protectedEmergencyAccount: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 150000),
            account("ACC_EF", "Emergency Fund", "Savings", "Asset", 300000, { protected: true }),
            account("ACC_CAR", "Car Loan", "Car Loan", "Liability", 300000)
        ],
        recurringBills: standardBills(),
        transactions: novemberActivity(),
        goals: [
            goal("GOAL_EF", "Emergency Fund", 300000, 300000, {
                goalMode: "PROTECTED",
                protectionRole: "EMERGENCY",
                goalAccountId: "ACC_EF"
            })
        ]
    }),

    // 8. Credit card spending and paying it off.
    creditCard: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 100000),
            account("ACC_CC", "Visa", "Credit Card", "Liability", 10000)
        ],
        recurringBills: [],
        transactions: [
            // 5,000 dinner charged to the card: debt should go UP.
            tx(sheetDate(2026, 11, 10), 5000, "Expense", "ACC_CC", { Details: "Dinner" })
        ],
        goals: []
    }),

    // 9. Start of a month before any income is recorded.
    beforePayday: () => ({
        accounts: [
            account("ACC_CHK", "Checking", "Checking", "Asset", 600000),
            account("ACC_SAV", "Savings", "Savings", "Asset", 400000, { protected: true })
        ],
        recurringBills: [
            bill("BILL1", "Rent", "BILL", "Expense", 25000, 1)
        ],
        transactions: [],
        goals: []
    }),

    // 10. Shaped like the owner's real data (Nov 2026): little
    //     everyday cash, savings kept in protected accounts, a
    //     housing loan, the only bill left before payday is small.
    //     Right answer: bills are covered, so no "shortfall" or
    //     Protection Mode; keep building the emergency reserve.
    ownerLike: () => ({
        accounts: [
            account("ACC_CHK", "Security Bank Debit", "Checking", "Asset", 19505.22),
            account("ACC_CC", "Security Bank Credit", "Credit Card", "Liability", 10004.6),
            account("ACC_MET", "Metro Bank Savings", "Savings", "Asset", 88000, { protected: true }),
            account("ACC_RCBC", "RCBC Savings", "Savings", "Asset", 12000.34, { protected: true }),
            account("ACC_GT", "GoTrade", "Investment", "Asset", 7000),
            account("ACC_MP2", "MP2", "Investment", "Asset", 11000),
            account("ACC_MARI", "MariBank", "Savings", "Asset", 0),
            account("ACC_CASH", "Cash Wallet", "Cash", "Asset", 5450),
            account("ACC_HL", "Housing Loan", "Housing Loan", "Liability", 639437.53)
        ],
        recurringBills: [
            bill("BILL_HL", "Housing Loan", "DEBT", "Debt", 16395.83, 15),
            bill("BILL_NET", "Internet", "BILL", "Expense", 4500, 25),
            bill("BILL_LIFE", "Groceries", "LIFESTYLE", "Expense", 15948.99, 18)
        ],
        // November activity recorded without an account, so the
        // balances above stay as they are.
        transactions: [
            tx(sheetDate(2026, 11, 15), 140834.78, "Income", "", { Details: "Salary" }),
            tx(sheetDate(2026, 11, 10), 68976.45, "Expense", "", { Details: "Spending" }),
            tx(sheetDate(2026, 11, 15), 16395.83, "Debt", "", { Details: "Housing Loan" })
        ],
        goals: [
            goal("GOAL_HOME", "House Fund", 500000, 100000, {
                goalMode: "PROTECTED",
                monthlyContribution: 18895.83
            })
        ]
    }),

    // 11. Brand new user: nothing entered yet.
    empty: () => ({
        accounts: [],
        recurringBills: [],
        transactions: [],
        goals: []
    })
};

module.exports = { SCENARIOS, account, bill, tx, goal, sheetDate };
