import { MarkerIconColor, MarkerIconValue } from '@interfaces/survey';

/**
 * Colours available for single-colour (TREDS) marker icons, in display order.
 * The colour key is stored with the icon, so changing a value here recolours existing markers.
 * Keep in sync with server/src/application/markerIcon.ts.
 */
export const markerIconColors: Record<MarkerIconColor, string> = {
  black: '#000000',
  blue: '#0074A4',
  red: '#AD3963',
  green: '#418154',
  violet: '#7361A2',
};

export const markerIconColorKeys = Object.keys(
  markerIconColors,
) as MarkerIconColor[];

export const defaultMarkerIconColor: MarkerIconColor = 'black';

/**
 * Returns the hex value of a marker icon colour. Unknown keys fall back to the default colour.
 * @param color Marker icon colour key
 */
export function getMarkerIconColorValue(color: string | null | undefined) {
  return (
    markerIconColors[color as MarkerIconColor] ??
    markerIconColors[defaultMarkerIconColor]
  );
}

/**
 * Replaces `currentColor` in a single-colour SVG icon with the selected colour.
 * SVGs without `currentColor` (emojis, app icons) are returned unchanged.
 * @param svg Icon SVG
 * @param color Selected colour key, defaults to black
 */
export function resolveMarkerIconSvg(
  svg: string | null | undefined,
  color: MarkerIconColor | null | undefined,
) {
  if (!svg) {
    return svg ?? null;
  }
  return svg.replace(/currentColor/g, getMarkerIconColorValue(color));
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
        markerIconColor: value.color ?? defaultMarkerIconColor,
      }),
  };
}

/**
 * Resolves the SVG to send to a map for a map question's point style
 * @param point Point feature style of a map question
 */
export function getPointMarkerSvg(
  point:
    | {
        markerIcon?: string | null;
        markerIconColor?: MarkerIconColor;
      }
    | null
    | undefined,
) {
  return resolveMarkerIconSvg(point?.markerIcon, point?.markerIconColor);
}
