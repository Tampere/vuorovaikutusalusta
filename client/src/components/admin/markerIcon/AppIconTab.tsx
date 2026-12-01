import { MapMarkerIcon } from '@interfaces/survey';
import { Box } from '@mui/material';
import { useToasts } from '@src/stores/ToastContext';
import { useTranslations } from '@src/stores/TranslationContext';
import { request } from '@src/utils/request';
import React, { useEffect, useState } from 'react';
import { IconGrid } from './IconGrid';

interface Props {
  selectedSvg: string | null;
  onSelect: (svg: string) => void;
}

/**
 * Marker icons stored in the application database (application.map_marker_icon)
 */
export function AppIconTab({ selectedSvg, onSelect }: Props) {
  const { tr } = useTranslations();
  const { showToast } = useToasts();
  const [icons, setIcons] = useState<MapMarkerIcon[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function loadIcons() {
      try {
        const icons = await request<MapMarkerIcon[]>(
          '/api/feature-styles/marker-icons',
        );
        if (!cancelled) {
          setIcons(icons);
        }
      } catch (error) {
        if (!cancelled) {
          showToast({
            message: tr.MarkerIconSelect.errorFetchingIcons,
            severity: 'error',
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadIcons();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Box sx={{ maxHeight: '22rem', overflowY: 'auto', p: '2px' }}>
      <IconGrid
        items={icons.map((icon) => ({
          key: icon.id,
          label: icon.name,
          svg: icon.svg,
        }))}
        loading={loading}
        emptyMessage={tr.MarkerIconSelect.noAppIcons}
        selectedSvg={selectedSvg}
        onSelect={(item) => onSelect(item.svg)}
      />
    </Box>
  );
}
