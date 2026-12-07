import {
  BudgetAllocationDirection,
  SurveyGeoBudgetingQuestion,
} from '@interfaces/survey';
import {
  Alert,
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
} from '@mui/material';
import RichTextEditor from '@src/components/RichTextEditor';
import { useSurvey } from '@src/stores/SurveyContext';
import { useTranslations } from '@src/stores/TranslationContext';
import React from 'react';
import { useParams } from 'react-router-dom';
import AmountField from './AmountField';
import GeoBudgetTargets from './GeoBudgetTargets';

interface Props {
  section: SurveyGeoBudgetingQuestion;
  disabled?: boolean;
  onChange: (section: SurveyGeoBudgetingQuestion) => void;
}

export default function EditGeoBudgetingQuestion({
  section,
  disabled,
  onChange,
}: Props) {
  const { tr, surveyLanguage } = useTranslations();
  const { activeSurvey } = useSurvey();
  const { pageId } = useParams<{ pageId: string }>();

  const page = activeSurvey?.pages.find((page) => page.id === Number(pageId));
  const hasMapSidebar = !page || page.sidebar?.type === 'map';

  return (
    <>
      {!hasMapSidebar && (
        <Alert severity="info">{tr.GeoBudgetingQuestion.noMapSidebar}</Alert>
      )}
      <FormGroup row>
        <FormControlLabel
          label={tr.SurveySections.isRequired}
          control={
            <Checkbox
              name="is-required"
              disabled={disabled}
              checked={section.isRequired}
              onChange={(event) => {
                onChange({
                  ...section,
                  isRequired: event.target.checked,
                });
              }}
            />
          }
        />
      </FormGroup>
      <Box sx={{ display: 'flex', gap: 2 }}>
        <AmountField
          label={tr.GeoBudgetingQuestion.totalBudget}
          disabled={disabled}
          value={section.totalBudget}
          onChange={(totalBudget) => {
            onChange({ ...section, totalBudget });
          }}
        />
        <TextField
          label={tr.GeoBudgetingQuestion.unit}
          disabled={disabled}
          value={section.unit ?? ''}
          onChange={(event) => {
            onChange({
              ...section,
              unit: event.target.value,
            });
          }}
        />
      </Box>
      <GeoBudgetTargets
        targets={section.targets ?? []}
        unit={section.unit}
        disabled={disabled}
        onChange={(targets) => {
          onChange({
            ...section,
            targets,
          });
        }}
      />
      <FormControl>
        <FormLabel>{tr.GeoBudgetingQuestion.allocationDirection}</FormLabel>
        <RadioGroup
          value={section.allocationDirection ?? 'increasing'}
          onChange={(event) => {
            onChange({
              ...section,
              allocationDirection: event.target
                .value as BudgetAllocationDirection,
            });
          }}
        >
          <FormControlLabel
            value="increasing"
            label={tr.GeoBudgetingQuestion.allocationDirectionIncreasing}
            control={<Radio disabled={disabled} />}
          />
          <FormControlLabel
            value="decreasing"
            label={tr.GeoBudgetingQuestion.allocationDirectionDecreasing}
            control={<Radio disabled={disabled} />}
          />
        </RadioGroup>
      </FormControl>
      <RichTextEditor
        label={tr.GeoBudgetingQuestion.helperText}
        disabled={disabled}
        value={section.helperText?.[surveyLanguage] ?? ''}
        onChange={(value) => {
          onChange({
            ...section,
            helperText: {
              ...section.helperText,
              [surveyLanguage]: value,
            },
          });
        }}
      />
    </>
  );
}
