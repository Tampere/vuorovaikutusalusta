import { SurveyGeoBudgetingQuestion } from '@interfaces/survey';
import {
  Box,
  LinearProgress,
  linearProgressClasses,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import React from 'react';

interface Props {
  question: SurveyGeoBudgetingQuestion;
  usedBudget: number;
}

/**
 * Formats a budget amount with the question's unit
 */
export function useBudgetFormatter(unit: string | undefined) {
  const { surveyLanguage } = useTranslations();
  const formatter = new Intl.NumberFormat(surveyLanguage, {
    maximumFractionDigits: 2,
  });
  return (amount: number) => `${formatter.format(amount)} ${unit ?? ''}`.trim();
}

/**
 * Budget row of a geo-budgeting question: used or remaining budget, depending on the allocation direction
 */
export default function GeoBudgetingBudgetBar({ question, usedBudget }: Props) {
  const { tr } = useTranslations();
  const format = useBudgetFormatter(question.unit);

  const totalBudget = question.totalBudget ?? 0;
  const remainingBudget = totalBudget - usedBudget;
  const isDecreasing = question.allocationDirection === 'decreasing';
  const shownAmount = isDecreasing ? remainingBudget : usedBudget;
  const label = isDecreasing
    ? tr.GeoBudgetingQuestion.remaining
    : tr.GeoBudgetingQuestion.used;
  const progress =
    totalBudget > 0
      ? Math.min(Math.max((shownAmount / totalBudget) * 100, 0), 100)
      : 0;
  const text = `${format(shownAmount)} / ${format(totalBudget)}`;

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
      <Stack sx={{ minWidth: '6rem' }}>
        <Typography variant="caption" color="text.secondary">
          {label}
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          {text}
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={progress}
        aria-label={`${tr.GeoBudgetingQuestion.budget}: ${label} ${text}`}
        sx={{
          flex: 1,
          height: 12,
          borderRadius: 6,
          [`& .${linearProgressClasses.bar}`]: {
            borderRadius: 6,
          },
        }}
      />
    </Box>
  );
}
