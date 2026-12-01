import {
  defaultMarkerIconThemeColors,
  emojiToSvg,
  getMarkerIconThemeColors,
  getPointMarkerSvg,
  markerIconValueToPointStyle,
  pointStyleToMarkerIconValue,
  resolveMarkerIconSvg,
} from './markerIcon';

const tredsSvg =
  '<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><path d="M0 0h24v24H0z"></path></svg>';
const appSvg =
  '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5" fill="#ff0000"/></svg>';
const themeColors = { primary: '#111111', secondary: '#222222' };

describe('resolveMarkerIconSvg', () => {
  it('replaces currentColor with the selected theme colour', () => {
    expect(resolveMarkerIconSvg(tredsSvg, 'secondary', themeColors)).toBe(
      tredsSvg.replace('currentColor', '#222222'),
    );
  });

  it('defaults to the primary colour', () => {
    expect(resolveMarkerIconSvg(tredsSvg, undefined, themeColors)).toContain(
      'fill="#111111"',
    );
  });

  it('falls back to the default theme colours', () => {
    expect(resolveMarkerIconSvg(tredsSvg, 'primary')).toContain(
      `fill="${defaultMarkerIconThemeColors.primary}"`,
    );
  });

  it('leaves icons without currentColor untouched', () => {
    expect(resolveMarkerIconSvg(appSvg, 'secondary', themeColors)).toBe(appSvg);
  });

  it('returns null for missing icons', () => {
    expect(resolveMarkerIconSvg(null, 'primary', themeColors)).toBeNull();
    expect(resolveMarkerIconSvg(undefined, 'primary', themeColors)).toBeNull();
  });
});

describe('getMarkerIconThemeColors', () => {
  it('reads colours from a palette', () => {
    expect(
      getMarkerIconThemeColors({
        primary: { main: '#aaaaaa' },
        secondary: { main: '#bbbbbb' },
      }),
    ).toEqual({ primary: '#aaaaaa', secondary: '#bbbbbb' });
  });

  it('falls back to default colours', () => {
    expect(getMarkerIconThemeColors(null)).toEqual(
      defaultMarkerIconThemeColors,
    );
    expect(getMarkerIconThemeColors({ primary: { main: '#aaaaaa' } })).toEqual({
      ...defaultMarkerIconThemeColors,
      primary: '#aaaaaa',
    });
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
        color: 'secondary',
      }),
    ).toEqual({
      markerIcon: tredsSvg,
      markerIconSource: 'treds',
      markerIconColor: 'secondary',
    });
  });

  it('does not store a colour for other icons', () => {
    expect(markerIconValueToPointStyle({ svg: appSvg, source: 'app' })).toEqual(
      { markerIcon: appSvg, markerIconSource: 'app' },
    );
  });

  it('clears everything when the icon is removed', () => {
    expect(
      markerIconValueToPointStyle({
        svg: null,
        source: 'treds',
        color: 'primary',
      }),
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
      getPointMarkerSvg(
        { markerIcon: tredsSvg, markerIconColor: 'secondary' },
        themeColors,
      ),
    ).toContain('fill="#222222"');
    expect(getPointMarkerSvg({ markerIcon: null }, themeColors)).toBeNull();
  });
});
