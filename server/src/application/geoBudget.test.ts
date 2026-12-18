import { createMockGeoBudgetingQuestion } from '@tests/data/survey';
import { findTarget, getTargetCounts, getUsedBudget } from './geoBudget';

const question = createMockGeoBudgetingQuestion(1);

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
