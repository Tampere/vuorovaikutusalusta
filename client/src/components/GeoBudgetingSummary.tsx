import {
  GeoBudgetingAnswer,
  SurveyGeoBudgetingQuestion,
} from '@interfaces/survey';
import { Box, Stack, Typography } from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import {
  findTarget,
  getTargetCounts,
  getTargetIconSrc,
  getUsedBudget,
} from '@src/utils/geoBudget';
import React, { useMemo } from 'react';
import GeoBudgetingBudgetBar, {
  useBudgetFormatter,
} from './GeoBudgetingBudgetBar';

interface Props {
  question: SurveyGeoBudgetingQuestion;
  value: GeoBudgetingAnswer[];
}

/**
 * Read-only summary of a geo-budgeting answer: placements per target and the used budget
 */
export default function GeoBudgetingSummary({ question, value }: Props) {
  const { tr, surveyLanguage } = useTranslations();
  const format = useBudgetFormatter(question.unit);

  const counts = useMemo(() => getTargetCounts(value), [value]);
  const usedBudget = useMemo(
    () => getUsedBudget(question, value),
    [question, value],
  );
  // Placements of targets that have since been removed from the question
  const removedTargetCount = useMemo(
    () =>
      Object.entries(counts)
        .filter(([key]) => !findTarget(question, key))
        .reduce((sum, [, count]) => sum + count, 0),
    [counts, question],
  );

  return (
    <Stack gap={1}>
      {question.targets
        ?.filter((target) => counts[target.key])
        .map((target) => (
          <Box
            key={target.key}
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            <img
              style={{ height: '1.5rem', width: '1.5rem' }}
              src={getTargetIconSrc(target.icon)}
              alt=""
            />
            <Typography>
              {target.name?.[surveyLanguage]}: {counts[target.key]}{' '}
              {tr.GeoBudgetingQuestion.pieces} × {format(target.price ?? 0)} ={' '}
              {format(counts[target.key] * (target.price ?? 0))}
            </Typography>
          </Box>
        ))}
      {removedTargetCount > 0 && (
        <Typography color="text.secondary">
          {tr.GeoBudgetingQuestion.removedTarget}: {removedTargetCount}{' '}
          {tr.GeoBudgetingQuestion.pieces}
        </Typography>
      )}
      <GeoBudgetingBudgetBar question={question} usedBudget={usedBudget} />
    </Stack>
  );
}
