import {
  MarkerIconColor,
  MarkerIconValue,
  SurveyMapQuestion,
} from '@interfaces/survey';

/**
 * Colours available for single-colour (TREDS) marker icons.
 * Keep in sync with client/src/utils/markerIcon.ts.
 */
const markerIconColors: Record<MarkerIconColor, string> = {
  black: '#000000',
  blue: '#0074A4',
  red: '#AD3963',
  green: '#418154',
  violet: '#7361A2',
};

const defaultMarkerIconColor: MarkerIconColor = 'black';

/**
 * Replaces `currentColor` in a single-colour SVG icon with the selected colour.
 * SVGs without `currentColor` (emojis, app icons) are returned unchanged.
 * @param svg Icon SVG
 * @param color Selected colour key, unknown keys fall back to black
 */
export function resolveMarkerIconSvg(
  svg: string | null | undefined,
  color: MarkerIconColor | null | undefined,
) {
  if (!svg) {
    return null;
  }
  const colorValue =
    markerIconColors[color as MarkerIconColor] ??
    markerIconColors[defaultMarkerIconColor];
  return svg.replace(/currentColor/g, colorValue);
}

/**
 * Resolves the marker icon SVG of a map question for rendering on a map
 * @param question Map question
 */
export function resolveMarkerIcon(question: SurveyMapQuestion) {
  const point = question?.featureStyles?.point;
  return resolveMarkerIconSvg(point?.markerIcon, point?.markerIconColor);
}

/**
 * Resolves the SVG of a marker icon value (e.g. a geo-budgeting target icon) for rendering on a map
 * @param value Marker icon value
 */
export function resolveMarkerIconValue(
  value: MarkerIconValue | null | undefined,
) {
  return resolveMarkerIconSvg(value?.svg, value?.color);
}
