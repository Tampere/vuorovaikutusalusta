import { MarkerIconColor } from '@interfaces/survey';
import {
  emojiToSvg,
  getMarkerIconColorValue,
  getPointMarkerSvg,
  markerIconColorKeys,
  markerIconColors,
  markerIconValueToPointStyle,
  pointStyleToMarkerIconValue,
  resolveMarkerIconSvg,
} from './markerIcon';

const tredsSvg =
  '<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z"></path></svg>';
const appSvg =
  '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5" fill="#ff0000"/></svg>';

describe('marker icon colours', () => {
  it('contains the customer palette in display order', () => {
    expect(markerIconColors).toEqual({
      black: '#000000',
      blue: '#0074A4',
      red: '#AD3963',
      green: '#418154',
      violet: '#7361A2',
    });
    expect(markerIconColorKeys).toEqual([
      'black',
      'blue',
      'red',
      'green',
      'violet',
    ]);
  });

  it('falls back to black for missing or unknown colours', () => {
    expect(getMarkerIconColorValue(undefined)).toBe('#000000');
    expect(getMarkerIconColorValue('primary')).toBe('#000000');
  });
});

describe('resolveMarkerIconSvg', () => {
  it('replaces currentColor with the selected colour', () => {
    expect(resolveMarkerIconSvg(tredsSvg, 'red')).toBe(
      tredsSvg.replace('currentColor', '#AD3963'),
    );
  });

  it('defaults to black', () => {
    expect(resolveMarkerIconSvg(tredsSvg, undefined)).toContain(
      'fill="#000000"',
    );
  });

  it('uses black for colours stored before the palette existed', () => {
    expect(
      resolveMarkerIconSvg(tredsSvg, 'secondary' as MarkerIconColor),
    ).toContain('fill="#000000"');
  });

  it('leaves icons without currentColor untouched', () => {
    expect(resolveMarkerIconSvg(appSvg, 'blue')).toBe(appSvg);
  });

  it('returns null for missing icons', () => {
    expect(resolveMarkerIconSvg(null, 'blue')).toBeNull();
    expect(resolveMarkerIconSvg(undefined, 'blue')).toBeNull();
  });
});

describe('emojiToSvg', () => {
  it('renders the emoji as SVG text', () => {
    const svg = emojiToSvg('🌳');
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain('width="32" height="32"');
    expect(svg).toContain('>🌳</text>');
    expect(svg).not.toContain('dominant-baseline');
  });

  it('escapes markup characters', () => {
    expect(emojiToSvg('<b>&')).toContain('>&lt;b&gt;&amp;</text>');
  });
});

describe('map question point style conversion', () => {
  it('stores source and colour for TREDS icons', () => {
    expect(
      markerIconValueToPointStyle({
        svg: tredsSvg,
        source: 'treds',
        color: 'green',
      }),
    ).toEqual({
      markerIcon: tredsSvg,
      markerIconSource: 'treds',
      markerIconColor: 'green',
    });
  });

  it('defaults TREDS icons to black', () => {
    expect(
      markerIconValueToPointStyle({ svg: tredsSvg, source: 'treds' })
        .markerIconColor,
    ).toBe('black');
  });

  it('does not store a colour for other icons', () => {
    expect(markerIconValueToPointStyle({ svg: appSvg, source: 'app' })).toEqual(
      { markerIcon: appSvg, markerIconSource: 'app' },
    );
  });

  it('clears everything when the icon is removed', () => {
    expect(
      markerIconValueToPointStyle({ svg: null, source: 'treds', color: 'red' }),
    ).toEqual({ markerIcon: null });
  });

  it('reads legacy point styles', () => {
    expect(pointStyleToMarkerIconValue({ markerIcon: appSvg })).toEqual({
      svg: appSvg,
      source: undefined,
      color: undefined,
    });
    expect(pointStyleToMarkerIconValue(undefined).svg).toBeNull();
  });

  it('resolves the SVG of a point style', () => {
    expect(
      getPointMarkerSvg({ markerIcon: tredsSvg, markerIconColor: 'violet' }),
    ).toContain('fill="#7361A2"');
    expect(getPointMarkerSvg({ markerIcon: null })).toBeNull();
  });
});
