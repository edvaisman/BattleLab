/**
 * Neon #164 Delivery 55 — Memory & Foresight General Planner.
 *
 * Coordinates 4 commanders (`vanguard`, `left_flank`, `right_flank`, `reserve`)
 * across sequential reviews using:
 *   1. Either recurrent (`recurrent_gru_lite`) or history/attention window (`attention_window`) memory.
 *   2. Bounded predictive search over 1, 4, or 16 plausible situations inferred strictly
 *      from lawful reports (NEVER ground truth).
 */

import { verifyLawfulIsolation } from './lawfulObserver.js';
import { createMemoryState, updateMemory } from './memoryModels.js';
import { planWithBoundedSearch } from './predictiveSearch.js';
import {
  DEFAULT_MEMORY_CONFIG,
  type GeneralPlan,
  type LawfulReviewObservation,
  type MemoryConfig,
  type MemoryState,
  type PlanTemplateId,
  type ReviewDecisionRecord,
  type SearchBudget,
} from './types.js';

export interface MemoryForesightGeneralConfig {
  readonly memory: MemoryConfig;
  readonly searchBudget: SearchBudget;
  readonly seed: number;
  readonly strictIsolationAudit?: boolean;
}

export interface MemoryForesightGeneral {
  readonly config: MemoryForesightGeneralConfig;
  review(obs: LawfulReviewObservation): ReviewDecisionRecord;
  getMemoryState(): MemoryState;
  getHistory(): readonly ReviewDecisionRecord[];
  reset(): void;
}

export function createMemoryForesightGeneral(
  overrides: Omit<Partial<MemoryForesightGeneralConfig>, 'memory' | 'searchBudget'> & {
    seed: number;
    memory?: Partial<MemoryConfig>;
    searchBudget?: Partial<SearchBudget>;
  },
): MemoryForesightGeneral {
  const config: MemoryForesightGeneralConfig = {
    seed: overrides.seed,
    strictIsolationAudit: overrides.strictIsolationAudit ?? true,
    memory: {
      ...DEFAULT_MEMORY_CONFIG,
      ...overrides.memory,
    },
    searchBudget: {
      maxContinuations: overrides.searchBudget?.maxContinuations ?? 4,
      timeLimitMs: overrides.searchBudget?.timeLimitMs ?? 12,
      horizonReviews: overrides.searchBudget?.horizonReviews ?? 3,
    },
  };

  let memoryState: MemoryState = createMemoryState(config.memory);
  let lastTemplateId: PlanTemplateId | null = null;
  const history: ReviewDecisionRecord[] = [];

  return {
    config,
    review(obs: LawfulReviewObservation): ReviewDecisionRecord {
      if (config.strictIsolationAudit) {
        const audit = verifyLawfulIsolation(obs);
        if (!audit.ok) {
          throw new Error(
            `Lawful observation isolation violated: ${audit.violations.join(', ')}`,
          );
        }
      }

      const { state: nextMemory, belief } = updateMemory(memoryState, obs, config.memory);
      memoryState = nextMemory;

      const searchResult = planWithBoundedSearch(
        obs,
        belief,
        config.searchBudget,
        lastTemplateId,
        config.seed,
      );
      lastTemplateId = searchResult.chosenTemplate;

      const plan: GeneralPlan = {
        reviewIndex: obs.reviewIndex,
        tick: obs.tick,
        modelKind: config.memory.kind,
        templateId: searchResult.chosenTemplate,
        directives: searchResult.directives,
        belief,
        searchBudget: config.searchBudget,
        continuationsEvaluated: searchResult.continuationsEvaluated,
        searchElapsedMs: searchResult.elapsedMs,
        timedOut: searchResult.timedOut,
        candidateScores: searchResult.candidateScores,
        rationale:
          `model=${config.memory.kind} k=${config.searchBudget.maxContinuations} ` +
          `template=${searchResult.chosenTemplate} active=${belief.activeThreatSector} ` +
          `devThreat=${belief.developingThreatScore.toFixed(2)} ` +
          `fresh=${belief.freshReportCount} stale=${belief.staleReportCount} ` +
          `timedOut=${searchResult.timedOut}`,
      };

      const record: ReviewDecisionRecord = {
        plan,
        reportIdsUsed: obs.deliveredReports.map((r) => r.reportId),
        freshReports: belief.freshReportCount,
        staleReports: belief.staleReportCount,
        ...(memoryState.kind === 'attention_window'
          ? { attentionWeights: memoryState.lastAttentionWeights }
          : {}),
      };

      history.push(record);
      return record;
    },
    getMemoryState(): MemoryState {
      return memoryState;
    },
    getHistory(): readonly ReviewDecisionRecord[] {
      return history;
    },
    reset(): void {
      memoryState = createMemoryState(config.memory);
      lastTemplateId = null;
      history.length = 0;
    },
  };
}
