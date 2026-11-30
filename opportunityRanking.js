// ==================== FILE: opportunityRanking.js ====================

function getOpportunityScore(
    opportunity
) {

    const context =
        getAdvisorContext();

    const weights =
        CONFIG.opportunity.scoring;

    const impact =
        Number(
            opportunity.wealthImpact || 0
        );

    const confidence =
        Number(
            opportunity.confidence || 0
        );

    const priority =
        CONFIG.opportunity.priorityMap[
            opportunity.priority
        ] || 0;

    const alignment =
        CONFIG.opportunity.alignmentScores;

    let protectionAlignment =
        alignment.protectionAligned;

    if (
        context.liquidity.coverage <
        CONFIG.cashFlowDomain.cashFlow.minimumCoverage
    ) {
        protectionAlignment =
            alignment.protectionMisaligned;
    }

    let goalAcceleration =
        alignment.noGoalAcceleration;

    if (
        opportunity.type ===
        OpportunityType.GOAL_COMPLETION
    ) {
        goalAcceleration =
            alignment.goalAcceleration;
    }

    return (

        impact *
        weights.wealthImpact +

        confidence *
        weights.confidence +

        priority *
        weights.priority +

        protectionAlignment *
        weights.protectionAlignment +

        goalAcceleration *
        weights.goalAcceleration

    );

}

function getRankedOpportunities() {

    return getDetectedOpportunities()

        .map(item => ({
        
            ...item,
        
            score:
                Number(
                    getOpportunityScore(item)
                ).toFixed(2)
        
        }))

        // Types in CONFIG.opportunity.leadTypes come first, in
        // that order (protect first, then a fresh windfall);
        // the rest follow by score.
        .sort((a, b) => {
            const lead = CONFIG.opportunity.leadTypes || [];
            const rank = item => {
                const index = lead.indexOf(item.type);
                return index < 0 ? lead.length : index;
            };
            return rank(a) - rank(b) || b.score - a.score;
        });

}

function debugOpportunityScoring() {

    const opportunities =
        getDetectedOpportunities();

    return opportunities.map(item => ({

        title:
            item.title,

        type:
            item.type,

        priority:
            item.priority,

        confidence:
            item.confidence,

        wealthImpact:
            item.wealthImpact,

        score:
            getOpportunityScore(item)

    }));

}
