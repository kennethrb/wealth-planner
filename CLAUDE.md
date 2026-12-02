# Wealth Planner Architecture Rules

Before any implementation, read:

1. PROJECT_CONTEXT
2. SOURCE_OF_TRUTH_MAP
3. DATA_MODEL_REGISTRY
4. UI_DNA
5. AI_FRAMEWORK
6. CONFIGURATION_STANDARD
7. WEALTH_OS_BOOTSTRAP_PROMPT

Mandatory Rules:

- Decision > Metric
- Recommendation > Report
- Action > Data
- Protect > Allocate > Grow > Spend
- Every feature must answer:
  "What should I do next?"

Do not implement features before performing:
- Architectural Review
- Product Review
- Dependency Analysis
- Regression Risk Analysis

Do not introduce:
- Budgeting workflows
- Bookkeeping workflows
- Historical reporting features
- Accounting-driven UIs

Wealth Planner is a Personal Wealth Operating System.
