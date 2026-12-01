import {
  MarkerIconColor,
  SurveyMapQuestion,
  SurveyTheme,
} from '@interfaces/survey';

/**
 * Same colours as the default survey theme in the client (client/src/themes/survey.ts)
 */
const defaultThemeColors: Record<MarkerIconColor, string> = {
  primary: '#135b9a',
  secondary: '#abc872',
};

type ThemePalette = Partial<Record<MarkerIconColor, { main?: string }>>;

/**
 * Resolves the marker icon SVG of a map question for rendering on a map.
 * Single-colour icons (fill="currentColor") get the selected survey theme colour,
 * other icons are returned unchanged.
 * @param question Map question
 * @param theme Theme of the survey
 */
export function resolveMarkerIcon(
  question: SurveyMapQuestion,
  theme?: SurveyTheme | null,
) {
  const point = question?.featureStyles?.point;
  if (!point?.markerIcon) {
    return null;
  }
  const colorKey = point.markerIconColor ?? 'primary';
  const palette = (theme?.data as { palette?: ThemePalette })?.palette;
  const color = palette?.[colorKey]?.main ?? defaultThemeColors[colorKey];
  return point.markerIcon.replace(/currentColor/g, color);
}
