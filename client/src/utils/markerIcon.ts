import { MarkerIconColor, MarkerIconValue } from '@interfaces/survey';

/**
 * Concrete colours of the survey theme used for single-colour marker icons
 */
export interface MarkerIconThemeColors {
  primary: string;
  secondary: string;
}

/**
 * Minimal palette shape shared by MUI themes and stored survey theme data
 */
interface PaletteLike {
  primary?: { main?: string };
  secondary?: { main?: string };
}

/**
 * Same colours as the default survey theme (see themes/survey.ts)
 */
export const defaultMarkerIconThemeColors: MarkerIconThemeColors = {
  primary: '#135b9a',
  secondary: '#abc872',
};

/**
 * Picks the primary and secondary colours from a theme palette, falling back to the default survey theme
 * @param palette MUI theme palette or survey theme data palette
 */
export function getMarkerIconThemeColors(
  palette?: PaletteLike | null,
): MarkerIconThemeColors {
  return {
    primary: palette?.primary?.main ?? defaultMarkerIconThemeColors.primary,
    secondary:
      palette?.secondary?.main ?? defaultMarkerIconThemeColors.secondary,
  };
}

/**
 * Replaces `currentColor` in a single-colour SVG icon with the selected theme colour.
 * SVGs without `currentColor` (emojis, app icons) are returned unchanged.
 * @param svg Icon SVG
 * @param color Selected theme colour key, defaults to primary
 * @param themeColors Colours of the survey theme
 */
export function resolveMarkerIconSvg(
  svg: string | null | undefined,
  color: MarkerIconColor | null | undefined,
  themeColors: MarkerIconThemeColors = defaultMarkerIconThemeColors,
) {
  if (!svg) {
    return svg ?? null;
  }
  return svg.replace(/currentColor/g, themeColors[color ?? 'primary']);
}

/**
 * Converts an SVG string into a data URL usable in an <img> element
 * @param svg SVG markup
 */
export function svgToDataUrl(svg: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Converts an emoji into SVG markup so it can be used as a map marker.
 * Does not use `dominant-baseline`, as Oskari ignores it - the baseline is calculated manually instead.
 * @param emoji Emoji character(s)
 * @param size Icon size in pixels
 */
export function emojiToSvg(emoji: string, size = 32) {
  const padding = size * 0.25;
  const y = size / 2 + (size * 0.7) / 2;
  const escapedEmoji = emoji
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-padding / 2} ${
    -padding / 2
  } ${size + padding} ${
    size + padding
  }" width="${size}" height="${size}"><text x="${
    size / 2
  }" y="${y}" text-anchor="middle" font-size="${size}">${escapedEmoji}</text></svg>`;
}

/**
 * Reads the marker icon value of a map question's point style
 * @param point Point feature style of a map question
 */
export function pointStyleToMarkerIconValue(
  point?: {
    markerIcon?: string | null;
    markerIconSource?: MarkerIconValue['source'];
    markerIconColor?: MarkerIconColor;
  } | null,
): MarkerIconValue {
  return {
    svg: point?.markerIcon ?? null,
    source: point?.markerIconSource,
    color: point?.markerIconColor,
  };
}

/**
 * Converts a marker icon value into a map question's point style
 * @param value Marker icon value
 */
export function markerIconValueToPointStyle(value: MarkerIconValue) {
  return {
    markerIcon: value.svg,
    ...(value.svg && value.source && { markerIconSource: value.source }),
    ...(value.svg &&
      value.source === 'treds' && {
        markerIconColor: value.color ?? 'primary',
      }),
  };
}

/**
 * Resolves the SVG to send to a map for a map question's point style
 * @param point Point feature style of a map question
 * @param themeColors Colours of the survey theme
 */
export function getPointMarkerSvg(
  point:
    | {
        markerIcon?: string | null;
        markerIconColor?: MarkerIconColor;
      }
    | null
    | undefined,
  themeColors?: MarkerIconThemeColors,
) {
  return resolveMarkerIconSvg(
    point?.markerIcon,
    point?.markerIconColor,
    themeColors,
  );
}
