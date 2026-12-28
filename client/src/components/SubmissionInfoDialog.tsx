import { SubmissionInfo } from '@interfaces/survey';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import { keyboardAwareDialogSx } from '@src/utils/useKeyboardInset';
import React, { useState } from 'react';

interface Props {
  open: boolean;
  onCancel: () => void;
  onSubmit: (info: SubmissionInfo) => void;
}

const styles = {
  paragraph: {
    marginBottom: '1rem',
  },
};

export default function SubmissionInfoDialog({
  open,
  onCancel,
  onSubmit,
}: Props) {
  const { tr } = useTranslations();

  const [email, setEmail] = useState<string>(null);
  const [emailDirty, setEmailDirty] = useState(false);

  return (
    <Dialog
      open={open}
      onClose={() => {
        onCancel();
      }}
      sx={keyboardAwareDialogSx}
    >
      <DialogTitle>{tr.SubmissionInfoDialog.title}</DialogTitle>
      <DialogContent>
        <Typography variant="body1" sx={styles.paragraph}>
          {tr.SubmissionInfoDialog.text}
        </Typography>
        <TextField
          aria-label={tr.SubmissionInfoDialog.email}
          label={tr.SubmissionInfoDialog.email}
          error={emailDirty && !email?.length}
          value={email ?? ''}
          inputProps={{ type: 'email' }}
          style={{ width: '25rem', maxWidth: '100%' }}
          onChange={(event) => {
            setEmail(event.target.value.length > 0 ? event.target.value : null);
          }}
          onBlur={() => {
            setEmailDirty(true);
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>{tr.commands.cancel}</Button>
        <Button
          variant="contained"
          onClick={() => {
            onSubmit({ email });
          }}
        >
          {tr.SurveyStepper.submit}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
