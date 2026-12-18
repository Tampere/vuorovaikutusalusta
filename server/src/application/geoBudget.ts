import {
  GeoBudgetingAnswer,
  SurveyGeoBudgetingQuestion,
} from '@interfaces/survey';

/**
 * Geo-budgeting helpers.
 * Keep in sync with client/src/utils/geoBudget.ts.
 */

type GeoBudgetPlacement = Pick<GeoBudgetingAnswer, 'targetKey'>;

/**
 * Finds a target of a geo-budgeting question by its key
 * @param question Geo-budgeting question
 * @param key Target key
 */
export function findTarget(
  question: Pick<SurveyGeoBudgetingQuestion, 'targets'>,
  key: string,
) {
  return question.targets?.find((target) => target.key === key) ?? null;
}

/**
 * Counts placements per target key. Keys of removed targets are counted as well.
 * @param answer Placements of a geo-budgeting question
 */
export function getTargetCounts(
  answer: GeoBudgetPlacement[] | null | undefined,
) {
  return (answer ?? []).reduce<Record<string, number>>((counts, placement) => {
    counts[placement.targetKey] = (counts[placement.targetKey] ?? 0) + 1;
    return counts;
  }, {});
}

/**
 * Sums the prices of all placements. Placements of unknown (removed) targets cost nothing.
 * @param question Geo-budgeting question
 * @param answer Placements of the question
 */
export function getUsedBudget(
  question: Pick<SurveyGeoBudgetingQuestion, 'targets'>,
  answer: GeoBudgetPlacement[] | null | undefined,
) {
  return (answer ?? []).reduce(
    (sum, placement) =>
      sum + (findTarget(question, placement.targetKey)?.price ?? 0),
    0,
  );
}
