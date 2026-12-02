import { MarkerIconColor, SurveyMapQuestion } from '@interfaces/survey';
import { resolveMarkerIcon, resolveMarkerIconSvg } from './markerIcon';

const tredsSvg = '<svg fill="currentColor"><path d="M0 0"/></svg>';

function question(point: Partial<SurveyMapQuestion['featureStyles']['point']>) {
  return { featureStyles: { point } } as SurveyMapQuestion;
}

describe('resolveMarkerIcon', () => {
  it('colours TREDS icons with the selected colour', () => {
    expect(
      resolveMarkerIcon(
        question({ markerIcon: tredsSvg, markerIconColor: 'blue' }),
      ),
    ).toBe('<svg fill="#0074A4"><path d="M0 0"/></svg>');
  });

  it('defaults to black', () => {
    expect(resolveMarkerIcon(question({ markerIcon: tredsSvg }))).toBe(
      '<svg fill="#000000"><path d="M0 0"/></svg>',
    );
  });

  it('uses black for unknown colours', () => {
    expect(
      resolveMarkerIconSvg(tredsSvg, 'primary' as MarkerIconColor),
    ).toContain('#000000');
  });

  it('returns other icons unchanged', () => {
    const svg = '<svg><text>🌳</text></svg>';
    expect(resolveMarkerIcon(question({ markerIcon: svg }))).toBe(svg);
  });

  it('returns null without an icon', () => {
    expect(resolveMarkerIcon(question({ markerIcon: null }))).toBeNull();
    expect(resolveMarkerIcon({} as SurveyMapQuestion)).toBeNull();
  });
});
