import { SurveyGeoBudgetingQuestion } from '@interfaces/survey';
import {
  findTarget,
  getTargetCounts,
  getTargetIconSrc,
  getUsedBudget,
} from './geoBudget';

const question = {
  targets: [
    { key: 'target-bench', name: { fi: 'Penkki', en: 'Bench' }, price: 30 },
    { key: 'target-tree', name: { fi: 'Puu', en: 'Tree' }, price: 50 },
    { key: 'target-sign', name: { fi: 'Kyltti', en: 'Sign' }, price: 0 },
  ],
} as SurveyGeoBudgetingQuestion;

describe('geoBudget helpers', () => {
  it('finds targets by key', () => {
    expect(findTarget(question, 'target-tree')?.price).toBe(50);
    expect(findTarget(question, 'unknown')).toBeNull();
    expect(findTarget({ targets: undefined }, 'target-tree')).toBeNull();
  });

  it('counts placements per target, including removed targets', () => {
    expect(
      getTargetCounts([
        { targetKey: 'target-bench' },
        { targetKey: 'target-bench' },
        { targetKey: 'removed' },
      ]),
    ).toEqual({ 'target-bench': 2, removed: 1 });
    expect(getTargetCounts(null)).toEqual({});
  });

  it('sums the used budget', () => {
    expect(
      getUsedBudget(question, [
        { targetKey: 'target-bench' },
        { targetKey: 'target-tree' },
      ]),
    ).toBe(80);
  });

  it('treats free and removed targets as costing nothing', () => {
    expect(
      getUsedBudget(question, [
        { targetKey: 'target-sign' },
        { targetKey: 'target-sign' },
        { targetKey: 'removed' },
      ]),
    ).toBe(0);
    expect(getUsedBudget(question, undefined)).toBe(0);
  });
});

describe('getTargetIconSrc', () => {
  it('colours TREDS icons and falls back to the default point icon', () => {
    expect(
      getTargetIconSrc({
        svg: '<svg fill="currentColor"></svg>',
        source: 'treds',
        color: 'blue',
      }),
    ).toBe(
      `data:image/svg+xml;utf8,${encodeURIComponent(
        '<svg fill="#0074A4"></svg>',
      )}`,
    );
    expect(getTargetIconSrc(undefined)).toBe(
      '/api/feature-styles/icons/point_icon',
    );
  });
});
