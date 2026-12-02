import { Box, CircularProgress, Tooltip } from '@mui/material';
import { svgToDataUrl } from '@src/utils/markerIcon';
import React from 'react';

export interface IconGridItem {
  key: string | number;
  label: string;
  /** SVG stored as the selected value */
  svg: string;
  /** SVG shown in the grid, if it differs from the stored one (e.g. colour resolved) */
  previewSvg?: string;
}

interface Props {
  items: IconGridItem[];
  loading?: boolean;
  emptyMessage: string;
  /** SVG of the currently selected icon, used for highlighting it */
  selectedSvg?: string | null;
  onSelect: (item: IconGridItem) => void;
}

export function IconGrid({
  items,
  loading,
  emptyMessage,
  selectedSvg,
  onSelect,
}: Props) {
  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!items.length) {
    return (
      <Box sx={{ textAlign: 'center', p: 3, color: 'text.secondary' }}>
        {emptyMessage}
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(3.5rem, 1fr))',
        gap: 1,
      }}
    >
      {items.map((item) => {
        const isSelected = selectedSvg != null && item.svg === selectedSvg;
        return (
          <Tooltip key={item.key} title={item.label}>
            <Box
              component="button"
              type="button"
              aria-label={item.label}
              aria-pressed={isSelected}
              onClick={() => onSelect(item)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                aspectRatio: '1',
                padding: 1,
                border: '1px solid',
                borderColor: isSelected ? 'primary.main' : 'divider',
                outline: isSelected ? '1px solid' : 'none',
                outlineColor: 'primary.main',
                borderRadius: 1,
                background: 'transparent',
                cursor: 'pointer',
                '&:hover': { backgroundColor: 'action.hover' },
                '&:focus-visible': {
                  outline: '2px solid',
                  outlineColor: 'primary.main',
                },
              }}
            >
              <img
                src={svgToDataUrl(item.previewSvg ?? item.svg)}
                alt=""
                style={{ width: '100%', height: '100%', maxHeight: '2.5rem' }}
              />
            </Box>
          </Tooltip>
        );
      })}
    </Box>
  );
}
