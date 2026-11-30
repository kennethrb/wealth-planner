const FEATURE_GUIDES = {
    networth: {
        title: "Net Worth",
        what: "The difference between everything you own and everything you owe.",
        formula: "Assets − Liabilities",
        example: "₱789,000 − ₱440,000 = ₱349,000",
        interpretation: () => {
            const amount = document.querySelector("#networth .networth-strip-value")?.textContent || "Unavailable";
            return `
      Your current net worth is ${amount}.
      A positive net worth means your assets exceed your liabilities.
    `;
        },
        why: "Net worth is the most important measure of overall financial health."
    },
    projection: {
        title: "Wealth Projection",
        what: "An estimate of how your current financial plan may affect your future wealth.",
        formula: "Current Assets + Annual Surplus − Liabilities",
        example: "₱789,000 + ₱120,000 − ₱440,000 = ₱469,000",
        interpretation: () => "A higher projected net worth indicates that your income, savings, and debt strategy are helping grow wealth over time.",
        why: "Projection helps you understand where today's financial decisions may lead in the future."
    },
    safeToSpend: {
        title: "Safe To Spend",
        what: "The amount available for discretionary spending after protecting upcoming bills and reserves.",
        formula: "Available Cash − Protected Bills − Protected Buffer",
        example: "₱30,000 − ₱20,000 − ₱5,000 = ₱5,000",
		interpretation:
		() => `Money available to spend before your next payday. It is not the same as Spare Cash, which also keeps your 6-month emergency reserve and is the amount to invest or put toward goals and debt.`,
		
		why:
		`Prevents overspending.`
    },
	cashFlow: {
	    title: "Cash Flow Command Center",
	    what: "Measures how safely your available cash can support your recurring financial obligations while identifying deployable capital.",
	    formula: "Available Cash ÷ Monthly Bill Load = Coverage Ratio",
	    example: "₱393,000 ÷ ₱37,000 = 10.6x Coverage",
		interpretation:
		() => `Measures how safely cash covers recurring bills.`,
		
		why:
		`Protects liquidity before recommending actions.`
	},
	wealthAdvisor: {
	    title: "Wealth Advisor",
	    what: "Identifies the highest-impact financial action you should take right now.",
	    formula: "Cash Flow + Goals + Opportunities + Capital Allocation → Recommended Action",
	    example: "Fund House Downpayment with ₱30,000",
		interpretation:
		() => `Determines the best financial action right now.`,
		
		why:
		`Turns information into action.`
	},
	goalFunding: {
	    title: "Goal Funding Optimizer",
	    what: "Identifies which goal creates the highest immediate wealth impact from available capital.",
	    formula: "Goal Progress + Completion Opportunity + Available Capital",
		example:
		"Spare Cash: ₱139,000 | Goal Gap: ₱30,000",
		interpretation:
		() => `Identifies the goal that creates the fastest progress.`,
		
		why:
		`Accelerates goal completion.`
	},
    fundingOptimization: {
        title: "Funding Optimization Advisor",
        what: "Detects account funding deficits and excess idle cash.",
        formula: "Required Funding − Available Funding",
        example: "Savings Account needs ₱2,000 additional funding.",
        interpretation: () => "Highlights accounts at risk of underfunding and recommends transfers.",
        why: "Improves cash allocation efficiency."
    },
	monthlyActionPlan: {
	    title: "Monthly Wealth Action Plan",
	    what: "Converts recommendations into prioritized actions ranked by wealth impact.",
	    formula: "Advisor Recommendations → Prioritized Actions",
	    example: "Fund House Downpayment → Deploy Spare Cash → Increase Long-Term Wealth",
	    interpretation: () => "Actions are sorted by expected impact on future wealth and financial outcomes.",
	    why: "Turns analysis into execution."
	},
    wealthSweep: {
        title: "Wealth Sweep",
		what:
		"Puts spare cash to work once your bills, buffer and 6-month emergency reserve are covered.",
        formula: "Everyday Cash − Bills Due Before Payday − Protected Goal Money − (Safety Buffer or Reserve Still Needed, whichever is larger) = Spare Cash",
		example:
		"₱200,000 − ₱43,000 − ₱0 − ₱18,000 = ₱139,000 Spare Cash",
		interpretation:
		() => `The same spare cash and split shown in Payday Plan and Cash Flow Command Center.`,
		
		why:
		`Prevents idle cash without touching money you need.`
    },
    payCycle: {
        title: "Pay Cycle",
        what: "Tracks the current pay cycle and the next payday.",
        formula: "Current Date → Next Payday",
        example: "Sep 18 → Oct 15",
        interpretation: () => "Used by Safe-To-Spend, Payday Planning, and Upcoming Bills.",
        why: "Provides operational context for spending decisions."
    },
	deployableCapital: {
	    title: "Spare Cash",
		what:
		"Money that can safely go to goals, investments and debt. Every card in Wealth Planner uses this one figure.",
		formula:
		"Everyday Cash − Bills Due Before Payday − Protected Goal Money − (Safety Buffer or Reserve Still Needed, whichever is larger)",
		example:
		"₱200,000 − ₱43,000 − ₱0 − ₱18,000 = ₱139,000",
		interpretation:
		`Split 30% goals, 20% debt, 50% investing. With no debt or no goal to fund, that share goes to investing.`,
		
		why:
		`Safe-To-Spend is different: it is what you can spend before payday, and it doesn't hold back the 6-month reserve.`
	},
  
};

function showFeatureGuide(key) {
  const guide = FEATURE_GUIDES[key];
  if (!guide) return;

  // Safe DOM assignments
  document.getElementById("guideTitle").textContent = guide.title || "";
  document.getElementById("guideWhat").textContent = guide.what || "";
  document.getElementById("guideFormula").textContent = guide.formula || "";
  document.getElementById("guideExample").textContent = guide.example || "";
  document.getElementById("guideWhy").innerHTML = (guide.why || "").replace(/\n/g, "<br>");

  // Dynamic interpretation evaluation
  let interpText = "";
  if (typeof guide.interpretation === "function") {
    try {
      interpText = guide.interpretation();
    } catch (err) {
      console.error("Error evaluating interpretation:", err);
      interpText = "Unable to compute dynamic interpretation.";
    }
  } else {
    interpText = guide.interpretation || "";
  }

  document.getElementById("guideInterpretation").innerHTML = interpText.trim().replace(/\n/g, "<br>");

  // Show Modal
  const modal = document.getElementById("featureGuideModal");
  if (modal) {
    modal.classList.add("show");
  }
}

function closeFeatureGuide() {
  const modal = document.getElementById("featureGuideModal");
  if (modal) {
    modal.classList.remove("show");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const modal = document.getElementById("featureGuideModal");
  if (modal) {
    modal.addEventListener("click", function (e) {
      if (e.target === modal) {
        closeFeatureGuide();
      }
    });
  }
});
