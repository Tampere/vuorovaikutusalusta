import { TextField, TextFieldProps } from '@mui/material';
import React, { useEffect, useState } from 'react';

type Props = Omit<TextFieldProps, 'value' | 'onChange' | 'type'> & {
  value: number | null | undefined;
  onChange: (value: number) => void;
};

/**
 * Number field for non-negative amounts.
 * Keeps the typed text as a draft, so that the field can be emptied while typing
 * (a controlled number input would otherwise turn an empty value back into "0").
 */
export default function AmountField({
  value,
  onChange,
  onBlur,
  slotProps,
  ...props
}: Props) {
  const [draft, setDraft] = useState(String(value ?? 0));

  // Sync the draft when the value changes from outside (or gets clamped)
  useEffect(() => {
    if (Number(draft) !== (value ?? 0)) {
      setDraft(String(value ?? 0));
    }
  }, [value]);

  return (
    <TextField
      {...props}
      type="number"
      value={draft}
      slotProps={{
        ...slotProps,
        htmlInput: { min: 0, ...(slotProps?.htmlInput as object) },
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        const number = Number(event.target.value);
        onChange(Number.isFinite(number) ? Math.max(number, 0) : 0);
      }}
      onBlur={(event) => {
        // Show an emptied field as zero once editing is done
        if (draft.trim() === '') {
          setDraft('0');
        }
        onBlur?.(event);
      }}
    />
  );
}
