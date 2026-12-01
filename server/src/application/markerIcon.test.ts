import { SurveyMapQuestion, SurveyTheme } from '@interfaces/survey';
import { resolveMarkerIcon } from './markerIcon';

const tredsSvg = '<svg fill="currentColor"><path d="M0 0"/></svg>';

function question(point: Partial<SurveyMapQuestion['featureStyles']['point']>) {
  return { featureStyles: { point } } as SurveyMapQuestion;
}

const theme: SurveyTheme = {
  id: 1,
  data: {
    palette: { primary: { main: '#933457' }, secondary: { main: '#f8de79' } },
  },
};

describe('resolveMarkerIcon', () => {
  it('colours TREDS icons with the survey theme', () => {
    expect(
      resolveMarkerIcon(
        question({ markerIcon: tredsSvg, markerIconColor: 'secondary' }),
        theme,
      ),
    ).toBe('<svg fill="#f8de79"><path d="M0 0"/></svg>');
  });

  it('uses the default theme colours without a survey theme', () => {
    expect(resolveMarkerIcon(question({ markerIcon: tredsSvg }), null)).toBe(
      '<svg fill="#135b9a"><path d="M0 0"/></svg>',
    );
  });

  it('returns other icons unchanged', () => {
    const svg = '<svg><text>🌳</text></svg>';
    expect(resolveMarkerIcon(question({ markerIcon: svg }), theme)).toBe(svg);
  });

  it('returns null without an icon', () => {
    expect(resolveMarkerIcon(question({ markerIcon: null }), theme)).toBeNull();
    expect(resolveMarkerIcon({} as SurveyMapQuestion, theme)).toBeNull();
  });
});
