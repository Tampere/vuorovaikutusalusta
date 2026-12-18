import { GeoBudgetTarget } from '@interfaces/survey';
import { Add, Delete, DragIndicator } from '@mui/icons-material';
import {
  Box,
  Fab,
  IconButton,
  InputAdornment,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ConfirmDialog from '@src/components/ConfirmDialog';
import { DndWrapper } from '@src/components/DragAndDrop/DndWrapper';
import { DragHandle } from '@src/components/DragAndDrop/SortableItem';
import { useSurvey } from '@src/stores/SurveyContext';
import { useTranslations } from '@src/stores/TranslationContext';
import React, { createRef, useEffect, useMemo, useState } from 'react';
import AmountField from './AmountField';
import MarkerIconSelector from './markerIcon/MarkerIconSelector';

const styles = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
  },
  target: {
    alignItems: 'center',
    gap: '1rem',
    background: 'rgba(0,0,0,0.2)',
    padding: '1rem 0.5rem',
    boxSizing: 'border-box',
  },
  nameInput: {
    flexGrow: 1,
  },
  priceInput: {
    width: '9rem',
  },
};

interface Props {
  targets: GeoBudgetTarget[];
  unit: string;
  disabled?: boolean;
  onChange: (targets: GeoBudgetTarget[]) => void;
}

export default function GeoBudgetTargets({
  targets,
  unit,
  disabled,
  onChange,
}: Props) {
  const { tr, surveyLanguage, initializeLocalizedObject } = useTranslations();
  const { originalActiveSurvey } = useSurvey();
  const [targetToRemove, setTargetToRemove] = useState<string | null>(null);

  // Array of references to the name input elements
  const inputRefs = useMemo(
    () =>
      Array(targets.length)
        .fill(null)
        .map(() => createRef<HTMLInputElement>()),
    [targets.length],
  );

  // Whenever input element count changes, focus on the last one
  useEffect(() => {
    const lastElement = inputRefs[inputRefs.length - 1]?.current;
    lastElement?.focus();
  }, [inputRefs.length]);

  function createTarget(): GeoBudgetTarget {
    return {
      key: crypto.randomUUID(),
      name: initializeLocalizedObject(''),
      price: 0,
    };
  }

  function updateTarget(key: string, values: Partial<GeoBudgetTarget>) {
    onChange(
      targets.map((target) =>
        target.key === key ? { ...target, ...values } : target,
      ),
    );
  }

  function removeTarget(key: string) {
    onChange(targets.filter((target) => target.key !== key));
  }

  /**
   * On enter, move to the name of the next target, or add a new target if on the last one
   */
  function handleEnter(event: React.KeyboardEvent, index: number) {
    if (!['Enter', 'NumpadEnter'].includes(event.nativeEvent.code)) {
      return;
    }
    event.preventDefault();
    if (index === targets.length - 1) {
      onChange([...targets, createTarget()]);
    } else {
      inputRefs[index + 1].current?.focus();
    }
  }

  /**
   * Answers can only reference targets that have been saved to a survey that has already started
   */
  function mayHaveAnswers(key: string) {
    const startDate = originalActiveSurvey?.startDate;
    return (
      Boolean(startDate) &&
      new Date(startDate) <= new Date() &&
      JSON.stringify(originalActiveSurvey).includes(key)
    );
  }

  return (
    <Box sx={styles.wrapper}>
      <Box sx={styles.row}>
        <Fab
          color="primary"
          disabled={disabled}
          aria-label={tr.GeoBudgetingQuestion.addTarget}
          size="small"
          onClick={() => {
            onChange([...targets, createTarget()]);
          }}
        >
          <Add />
        </Fab>
        <Typography style={{ paddingLeft: '1rem' }}>
          {tr.GeoBudgetingQuestion.targets}
        </Typography>
      </Box>
      <div>
        <DndWrapper
          onDragEnd={(dragOptions) => {
            onChange(
              dragOptions.newItemOrder.map((item) =>
                targets.find((target) => target.key === item.id),
              ),
            );
          }}
          sortableItems={targets.map((target, index) => ({
            id: target.key,
            renderElement: (isDragging) => (
              <Box sx={{ ...styles.row, ...styles.target }}>
                <DragHandle isDragging={isDragging}>
                  <DragIndicator />
                </DragHandle>
                <MarkerIconSelector
                  label={tr.GeoBudgetingQuestion.targetIcon}
                  value={target.icon ?? { svg: null }}
                  onChange={(icon) => {
                    updateTarget(target.key, {
                      icon: icon.svg ? icon : undefined,
                    });
                  }}
                />
                <TextField
                  sx={styles.nameInput}
                  inputRef={inputRefs[index]}
                  label={tr.GeoBudgetingQuestion.targetName}
                  variant="standard"
                  disabled={disabled}
                  size="small"
                  value={target.name?.[surveyLanguage] ?? ''}
                  onChange={(event) => {
                    updateTarget(target.key, {
                      name: {
                        ...target.name,
                        [surveyLanguage]: event.target.value,
                      },
                    });
                  }}
                  onKeyDown={(event) => handleEnter(event, index)}
                />
                <AmountField
                  sx={styles.priceInput}
                  label={tr.GeoBudgetingQuestion.targetPrice}
                  variant="standard"
                  disabled={disabled}
                  size="small"
                  value={target.price}
                  slotProps={{
                    input: {
                      endAdornment: unit ? (
                        <InputAdornment position="end">{unit}</InputAdornment>
                      ) : null,
                    },
                  }}
                  onChange={(price) => {
                    updateTarget(target.key, { price });
                  }}
                  onFocus={(event) => event.target.select()}
                  onKeyDown={(event) => handleEnter(event, index)}
                />
                <Tooltip title={tr.GeoBudgetingQuestion.removeTarget}>
                  <span>
                    <IconButton
                      aria-label={tr.GeoBudgetingQuestion.removeTarget}
                      disabled={disabled}
                      size="small"
                      onClick={() => {
                        if (mayHaveAnswers(target.key)) {
                          setTargetToRemove(target.key);
                        } else {
                          removeTarget(target.key);
                        }
                      }}
                    >
                      <Delete />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            ),
          }))}
        />
      </div>
      <ConfirmDialog
        open={Boolean(targetToRemove)}
        title={tr.GeoBudgetingQuestion.removeTarget}
        text={tr.GeoBudgetingQuestion.removeTargetConfirm}
        submitColor="error"
        onClose={(result) => {
          if (result && targetToRemove) {
            removeTarget(targetToRemove);
          }
          setTargetToRemove(null);
        }}
      />
    </Box>
  );
}
