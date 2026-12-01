import { MarkerIconColor } from '@interfaces/survey';
import Search from '@mui/icons-material/Search';
import {
  Box,
  InputAdornment,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import {
  MarkerIconThemeColors,
  resolveMarkerIconSvg,
} from '@src/utils/markerIcon';
import React, { useMemo, useState } from 'react';
import { IconGrid } from './IconGrid';
import { tredsIcons } from './tredsIcons.generated';

interface Props {
  selectedSvg: string | null;
  color: MarkerIconColor;
  themeColors: MarkerIconThemeColors;
  onColorChange: (color: MarkerIconColor) => void;
  onSelect: (svg: string) => void;
}

/**
 * Single-colour icons from the Tampere design system (TREDS), coloured with a survey theme colour
 */
export function TredsIconTab({
  selectedSvg,
  color,
  themeColors,
  onColorChange,
  onSelect,
}: Props) {
  const { tr } = useTranslations();
  const [search, setSearch] = useState('');

  const items = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();
    return tredsIcons
      .filter((icon) => icon.name.toLowerCase().includes(searchTerm))
      .map((icon) => ({
        key: icon.name,
        label: icon.name,
        svg: icon.svg,
        previewSvg: resolveMarkerIconSvg(icon.svg, color, themeColors),
      }));
  }, [search, color, themeColors]);

  const colorOptions: { key: MarkerIconColor; label: string }[] = [
    { key: 'primary', label: tr.MarkerIconSelect.primaryColor },
    { key: 'secondary', label: tr.MarkerIconSelect.secondaryColor },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <TextField
        size="small"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder={tr.MarkerIconSelect.searchIcons}
        slotProps={{
          htmlInput: { 'aria-label': tr.MarkerIconSelect.searchIcons },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <Search fontSize="small" />
              </InputAdornment>
            ),
          },
        }}
      />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="body2" id="treds-icon-color-label">
          {tr.MarkerIconSelect.iconColor}
        </Typography>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={color}
          aria-labelledby="treds-icon-color-label"
          onChange={(_, newColor: MarkerIconColor | null) => {
            if (newColor) {
              onColorChange(newColor);
            }
          }}
        >
          {colorOptions.map((option) => (
            <ToggleButton
              key={option.key}
              value={option.key}
              aria-label={option.label}
              title={option.label}
            >
              <Box
                sx={{
                  width: '1.25rem',
                  height: '1.25rem',
                  borderRadius: '50%',
                  border: '1px solid rgba(0,0,0,0.3)',
                  backgroundColor: themeColors[option.key],
                }}
              />
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>
      <Box sx={{ maxHeight: '18rem', overflowY: 'auto', p: '2px' }}>
        <IconGrid
          items={items}
          emptyMessage={tr.MarkerIconSelect.noIconsFound}
          selectedSvg={selectedSvg}
          onSelect={(item) => onSelect(item.svg)}
        />
      </Box>
    </Box>
  );
}
