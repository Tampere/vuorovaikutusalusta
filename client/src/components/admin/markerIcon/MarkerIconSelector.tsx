import {
  MarkerIconColor,
  MarkerIconSource,
  MarkerIconValue,
} from '@interfaces/survey';
import {
  Box,
  Button,
  FormControl,
  InputLabel,
  MenuItem,
  Popover,
  Select,
  Tab,
  Tabs,
} from '@mui/material';
import { useTranslations } from '@src/stores/TranslationContext';
import {
  defaultMarkerIconThemeColors,
  emojiToSvg,
  MarkerIconThemeColors,
  resolveMarkerIconSvg,
  svgToDataUrl,
} from '@src/utils/markerIcon';
import React, { useId, useRef, useState } from 'react';
import { AppIconTab } from './AppIconTab';
import { EmojiPicker } from './EmojiPicker';
import { TredsIconTab } from './TredsIconTab';

interface Props {
  value: MarkerIconValue;
  onChange: (value: MarkerIconValue) => void;
  /** Colours of the survey theme, used for single-colour (TREDS) icons */
  themeColors?: MarkerIconThemeColors;
  label?: string;
}

/**
 * Icons without a stored source were picked from the application icons before the source was tracked
 */
function getInitialTab(value: MarkerIconValue): MarkerIconSource {
  if (!value?.svg) {
    return 'emoji';
  }
  return value.source ?? 'app';
}

/**
 * Marker icon selector with emoji, TREDS and application icon tabs.
 * Independent of the question type, so it can be used by any question that needs an icon.
 */
export default function MarkerIconSelector({
  value,
  onChange,
  themeColors = defaultMarkerIconThemeColors,
  label,
}: Props) {
  const { tr } = useTranslations();
  const labelId = useId();
  const anchorRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<MarkerIconSource>(getInitialTab(value));
  const [tredsColor, setTredsColor] = useState<MarkerIconColor>(
    value?.color ?? 'primary',
  );

  const svg = value?.svg ?? null;
  const previewSvg = resolveMarkerIconSvg(svg, value?.color, themeColors);
  const labelText = label ?? tr.MarkerIconSelect.icon;

  function open() {
    setTab(getInitialTab(value));
    setTredsColor(value?.color ?? 'primary');
    setIsOpen(true);
  }

  function select(newValue: MarkerIconValue) {
    onChange(newValue);
    setIsOpen(false);
  }

  return (
    <>
      <FormControl ref={anchorRef} style={{ minWidth: '7rem' }}>
        <InputLabel id={labelId}>{labelText}</InputLabel>
        <Select
          labelId={labelId}
          label={labelText}
          // The select menu is never opened - the select only displays the value and opens the popover
          open={false}
          onOpen={open}
          value={svg ? 'selected' : ''}
          renderValue={() =>
            previewSvg && (
              <img
                style={{ height: '1.5rem', display: 'block' }}
                src={svgToDataUrl(previewSvg)}
                alt={tr.MarkerIconSelect.icon}
              />
            )
          }
        >
          <MenuItem value="selected" sx={{ display: 'none' }} />
          <MenuItem value="" sx={{ display: 'none' }} />
        </Select>
      </FormControl>

      <Popover
        open={isOpen}
        anchorEl={anchorRef.current}
        onClose={() => setIsOpen(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            width: 420,
            maxWidth: 'calc(100vw - 32px)',
          }}
        >
          <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
            <Tabs
              value={tab}
              onChange={(_, newTab: MarkerIconSource) => setTab(newTab)}
              variant="scrollable"
              scrollButtons="auto"
            >
              <Tab label={tr.MarkerIconSelect.emojiTab} value="emoji" />
              <Tab label={tr.MarkerIconSelect.tredsTab} value="treds" />
              <Tab label={tr.MarkerIconSelect.appTab} value="app" />
            </Tabs>
          </Box>

          <Box sx={{ p: tab === 'emoji' ? 0 : 2 }}>
            {tab === 'emoji' && (
              <EmojiPicker
                onSelect={(emoji) =>
                  select({ svg: emojiToSvg(emoji), source: 'emoji' })
                }
              />
            )}
            {tab === 'treds' && (
              <TredsIconTab
                selectedSvg={value?.source === 'treds' ? svg : null}
                color={tredsColor}
                themeColors={themeColors}
                onColorChange={(color) => {
                  setTredsColor(color);
                  // Recolour the already selected TREDS icon
                  if (svg && value?.source === 'treds') {
                    onChange({ ...value, color });
                  }
                }}
                onSelect={(tredsSvg) =>
                  select({ svg: tredsSvg, source: 'treds', color: tredsColor })
                }
              />
            )}
            {tab === 'app' && (
              <AppIconTab
                selectedSvg={value?.source === 'treds' ? null : svg}
                onSelect={(appSvg) => select({ svg: appSvg, source: 'app' })}
              />
            )}
          </Box>

          <Box
            sx={{
              display: 'flex',
              justifyContent: 'flex-end',
              borderTop: 1,
              borderColor: 'divider',
              p: 1,
            }}
          >
            <Button
              size="small"
              disabled={!svg}
              onClick={() => select({ svg: null })}
            >
              {tr.MarkerIconSelect.noIcon}
            </Button>
          </Box>
        </Box>
      </Popover>
    </>
  );
}
