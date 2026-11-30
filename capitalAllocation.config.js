const CapitalAllocationConfig = {
    // How spare cash is split. Spare cash is everyday cash after
    // bills due before payday, protected goal money, the safety
    // buffer and the 6-month reserve (getCapitalPosition), so no
    // share goes to the emergency fund. Payday Plan, Cash Flow
    // Command Center, Wealth Sweep, the Action Plan and the
    // Funding Optimizer all use this one split. A share with
    // nowhere to go (no debt, no goal to fund) moves to
    // investments. The three weights must add up to 1.
    spareCashSplit: {
        goals: 0.30,
        debtReduction: 0.20,
        investments: 0.50
    }
};
