import {
  GeoBudgetingAnswer,
  GeoBudgetTarget,
  SurveyGeoBudgetingQuestion,
  SurveyMapQuestion,
} from '@interfaces/survey';
import {
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormHelperText,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useSurveyMap } from '@src/stores/SurveyMapContext';
import { useTranslations } from '@src/stores/TranslationContext';
import {
  findTarget,
  getTargetCounts,
  getTargetIconSrc,
  getUsedBudget,
} from '@src/utils/geoBudget';
import { markerIconValueToPointStyle } from '@src/utils/markerIcon';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import GeoBudgetingBudgetBar, {
  useBudgetFormatter,
} from './GeoBudgetingBudgetBar';
import GeoBudgetingSummary from './GeoBudgetingSummary';
import MarkdownViewer from './MarkdownViewer';

interface Props {
  value: GeoBudgetingAnswer[];
  onChange: (value: GeoBudgetingAnswer[]) => void;
  question: SurveyGeoBudgetingQuestion;
  setDialogOpen: React.Dispatch<React.SetStateAction<boolean>>;
  readOnly?: boolean;
  validationErrors?: string[];
}

/**
 * Builds a point-only map question for the map context's drawing functions
 */
function toDrawingQuestion(
  question: SurveyGeoBudgetingQuestion,
  target: GeoBudgetTarget,
): SurveyMapQuestion {
  return {
    id: question.id,
    type: 'map',
    title: question.title,
    isRequired: question.isRequired,
    selectionTypes: ['point'],
    featureStyles: {
      point: markerIconValueToPointStyle(target.icon ?? { svg: null }),
      line: null,
      area: null,
    },
    subQuestions: [],
  };
}

export default function GeoBudgetingQuestion({
  value,
  onChange,
  question,
  setDialogOpen,
  readOnly = false,
  validationErrors = [],
}: Props) {
  const { tr, surveyLanguage } = useTranslations();
  const format = useBudgetFormatter(question.unit);
  const mobileWidth = useMediaQuery('(max-width:600px)');
  const {
    draw,
    isMapReady,
    drawing,
    stopDrawing,
    stopModifying,
    questionId: drawingQuestionId,
    editingMapAnswer,
    stopEditingMapAnswer,
    onModify,
    getAllLayers,
    visibleLayers,
  } = useSurveyMap();

  const [activeTargetKey, setActiveTargetKey] = useState<string | null>(null);
  const [deleteConfirmDialogOpen, setDeleteConfirmDialogOpen] = useState(false);

  const answers = value ?? [];
  const valueRef = useRef<GeoBudgetingAnswer[]>(answers);
  valueRef.current = answers;

  // Incremented whenever a drawing is started or cancelled - a finished drawing is only accepted if it is still the latest one
  const drawingTokenRef = useRef(0);

  const counts = useMemo(() => getTargetCounts(answers), [answers]);
  const usedBudget = useMemo(
    () => getUsedBudget(question, answers),
    [question, answers],
  );
  const remainingBudget = (question.totalBudget ?? 0) - usedBudget;

  const editedIndex =
    editingMapAnswer?.questionId === question.id
      ? editingMapAnswer.index
      : null;
  const editedAnswer = editedIndex != null ? answers[editedIndex] : null;
  const editedTarget = editedAnswer
    ? findTarget(question, editedAnswer.targetKey)
    : null;

  // Listen to geometry changes made in the "edit geometries" mode
  useEffect(() => {
    if (!isMapReady || readOnly || question.id == null) {
      return;
    }
    return onModify(question.id, (features) => {
      const updated = [...valueRef.current];
      features.forEach((feature) => {
        const index = feature.properties?.index;
        if (updated[index] && feature.geometry?.type === 'Point') {
          updated[index] = {
            ...updated[index],
            geometry: feature as GeoBudgetingAnswer['geometry'],
          };
        }
      });
      onChange(updated);
    });
  }, [isMapReady, readOnly, question.id]);

  // When another question starts drawing, this question's drawing is cancelled
  useEffect(() => {
    if (drawingQuestionId != null && drawingQuestionId !== question.id) {
      drawingTokenRef.current++;
      setActiveTargetKey(null);
    }
  }, [drawingQuestionId]);

  // When drawing gets stopped (e.g. on page change), clear the active target
  useEffect(() => {
    if (!drawing) {
      setActiveTargetKey(null);
    }
  }, [drawing]);

  // Deselect the active target if the map becomes unavailable
  useEffect(() => {
    if (!isMapReady) {
      drawingTokenRef.current++;
      setActiveTargetKey(null);
    }
  }, [isMapReady]);

  useEffect(() => {
    setDialogOpen(editedIndex != null || deleteConfirmDialogOpen);
  }, [editedIndex, deleteConfirmDialogOpen]);

  async function getVisibleLayerIds() {
    try {
      const layers = await getAllLayers();
      // Old Oskari might return drawing or feature layers as a string of format "userlayer_<number>", filter these out (as well as invisible layers)
      return layers
        .filter((layer) => layer.visible && typeof layer.id === 'number')
        .map((layer) => layer.id as number);
    } catch {
      return visibleLayers ?? [];
    }
  }

  function cancelDrawing() {
    drawingTokenRef.current++;
    setActiveTargetKey(null);
    stopDrawing(question.id);
  }

  async function placeTarget(target: GeoBudgetTarget) {
    const token = ++drawingTokenRef.current;
    setActiveTargetKey(target.key);
    stopModifying();

    const geometry = await draw('point', toDrawingQuestion(question, target));
    // Ignore drawings that were cancelled or replaced by a newer one
    if (token !== drawingTokenRef.current) {
      return;
    }
    // Clear the drawn point from the drawing layer - it is shown as a marker from now on.
    // Pass null explicitly: the question ID captured in this closure may be stale.
    stopDrawing(null);
    setActiveTargetKey(null);
    if (!geometry || geometry.geometry?.type !== 'Point') {
      return;
    }

    const mapLayers = await getVisibleLayerIds();
    onChange([
      ...valueRef.current,
      {
        targetKey: target.key,
        geometry: geometry as GeoBudgetingAnswer['geometry'],
        mapLayers,
      },
    ]);
  }

  function selectTarget(target: GeoBudgetTarget) {
    if (activeTargetKey === target.key) {
      cancelDrawing();
    } else {
      placeTarget(target);
    }
  }

  function getTargetButton(target: GeoBudgetTarget) {
    const count = counts[target.key] ?? 0;
    const price = target.price ?? 0;
    const exceedsBudget = price > remainingBudget;
    const isDisabled = !isMapReady || exceedsBudget;
    const name = target.name?.[surveyLanguage] ?? '';
    const ariaLabel = [
      name,
      format(price),
      count > 0
        ? tr.GeoBudgetingQuestion.placed.replace('{x}', String(count))
        : tr.GeoBudgetingQuestion.notPlaced,
      exceedsBudget ? tr.GeoBudgetingQuestion.exceedsBudget : null,
    ]
      .filter(Boolean)
      .join(', ');

    return (
      <ToggleButton
        key={target.key}
        id={`${question.id}-${target.key}-draw-button`}
        value={target.key}
        aria-label={ariaLabel}
        disabled={isDisabled}
        selected={activeTargetKey === target.key}
        onChange={() => selectTarget(target)}
        sx={{
          justifyContent: 'flex-start',
          textTransform: 'none',
          textAlign: 'left',
          // Dim only the icon and the texts, so that the count badge keeps its style
          ...(isDisabled && {
            '& img': { opacity: 0.5, filter: 'grayscale(100%)' },
            '& .geo-budget-target-text': { opacity: 0.5 },
          }),
        }}
      >
        <Badge badgeContent={count} color="secondary">
          <img
            style={{ height: '2rem', width: '2rem' }}
            src={getTargetIconSrc(target.icon)}
            alt=""
          />
        </Badge>
        <Box
          className="geo-budget-target-text"
          sx={{ marginLeft: '1rem', textAlign: 'left' }}
        >
          <Typography>{name}</Typography>
          <Typography variant="body2" color="text.secondary">
            {format(price)}
          </Typography>
        </Box>
      </ToggleButton>
    );
  }

  if (readOnly) {
    return <GeoBudgetingSummary question={question} value={answers} />;
  }

  return (
    <>
      <div
        id={`${question.id}-input`}
        style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}
      >
        {question.helperText?.[surveyLanguage] && (
          <MarkdownViewer>{question.helperText[surveyLanguage]}</MarkdownViewer>
        )}
        <GeoBudgetingBudgetBar question={question} usedBudget={usedBudget} />
        {mobileWidth ? (
          <ToggleButtonGroup
            orientation="vertical"
            aria-label={tr.GeoBudgetingQuestion.targetSelection}
          >
            {question.targets?.map(getTargetButton)}
          </ToggleButtonGroup>
        ) : (
          // On larger screens, show the targets as separate buttons in a grid
          <Box
            role="group"
            aria-label={tr.GeoBudgetingQuestion.targetSelection}
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(12rem, 1fr))',
              gap: 1.5,
            }}
          >
            {question.targets?.map(getTargetButton)}
          </Box>
        )}
        {activeTargetKey !== null && (
          <FormHelperText>
            {tr.MapQuestion.selectionHelperText.point}
          </FormHelperText>
        )}
        {validationErrors.includes('removedTarget') && (
          <FormHelperText error>
            {tr.GeoBudgetingQuestion.removedTargetPlacements}
          </FormHelperText>
        )}
        {validationErrors.includes('budgetExceeded') && (
          <FormHelperText error>
            {tr.GeoBudgetingQuestion.budgetExceeded}
          </FormHelperText>
        )}
      </div>
      {/* Dialog for a placed target clicked on the map */}
      <Dialog
        open={editedIndex != null && !deleteConfirmDialogOpen}
        onClose={() => stopEditingMapAnswer()}
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <img
            style={{ height: '2rem', width: '2rem' }}
            src={getTargetIconSrc(editedTarget?.icon)}
            alt=""
          />
          {editedTarget
            ? editedTarget.name?.[surveyLanguage]
            : tr.GeoBudgetingQuestion.removedTarget}
        </DialogTitle>
        {editedTarget && (
          <DialogContent>
            <Typography>{format(editedTarget.price ?? 0)}</Typography>
          </DialogContent>
        )}
        <DialogActions>
          <Button
            color="error"
            onClick={() => {
              setDeleteConfirmDialogOpen(true);
            }}
          >
            {tr.MapQuestion.removeAnswer}
          </Button>
          <Button variant="contained" onClick={() => stopEditingMapAnswer()}>
            {tr.commands.close}
          </Button>
        </DialogActions>
      </Dialog>
      <ConfirmDialog
        open={deleteConfirmDialogOpen}
        text={tr.GeoBudgetingQuestion.confirmRemovePlacement}
        submitColor="error"
        onClose={(result) => {
          if (result && editedIndex != null) {
            onChange(answers.filter((_, index) => index !== editedIndex));
            stopEditingMapAnswer();
          }
          setDeleteConfirmDialogOpen(false);
        }}
      />
    </>
  );
}
