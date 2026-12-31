import { Survey } from '@interfaces/survey';
import { getDb } from '@src/database';
import { BadRequestError } from '@src/error';
import { createMockSurvey } from '@tests/data/survey';
import { validateSurveyContentIds } from './surveyContentIds';

jest.mock('@src/database');

const mockDb = getDb() as jest.Mocked<ReturnType<typeof getDb>>;

function createSurvey(sections: unknown[], conditions = {}): Survey {
  const survey = createMockSurvey(1, 100);
  survey.pages[0].sections = sections as Survey['pages'][0]['sections'];
  survey.pages[0].conditions = conditions;
  return survey;
}

/** Validates the survey and returns the checked IDs for each table */
async function getCheckedIds(survey: Survey) {
  await validateSurveyContentIds(survey, mockDb);
  return Object.fromEntries(
    mockDb.manyOrNone.mock.calls.map(([query, values]) => {
      expect(values.surveyId).toBe(survey.id);
      const [, table] = String(query).match(/data\.(\w+)_id_seq/);
      return [table, values.existingIds];
    }),
  );
}

describe('validateSurveyContentIds', () => {
  beforeEach(() => {
    mockDb.manyOrNone.mockReset();
    mockDb.manyOrNone.mockResolvedValue([]);
  });

  it('checks IDs from all levels of the survey', async () => {
    const survey = createSurvey(
      [
        {
          id: 1,
          options: [{ id: 10 }],
          followUpSections: [
            {
              id: 2,
              options: [{ id: 11 }],
              subQuestions: [{ id: 3, options: [{ id: 12 }] }],
            },
          ],
        },
        { id: '4', groups: [{ id: 20, options: [{ id: 13 }] }] },
        { id: 5, subQuestions: [{ id: 6, options: [{ id: 14 }] }] },
      ],
      { 7: { equals: [], lessThan: [], greaterThan: [] } },
    );

    const ids = await getCheckedIds(survey);
    expect(ids.survey_page).toEqual([100]);
    expect(ids.page_section.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(ids.option.sort()).toEqual([10, 11, 12, 13, 14]);
    expect(ids.option_group).toEqual([20]);
  });

  it('ignores new content', async () => {
    const survey = createSurvey([
      { id: -1, options: [{ id: null }, {}], groups: [{ id: null }] },
      { id: null },
    ]);
    await expect(getCheckedIds(survey)).resolves.toEqual({
      survey_page: [100],
    });
  });

  it('rejects content of other surveys', async () => {
    mockDb.manyOrNone.mockResolvedValue([{ id: '100' }]);
    await expect(
      validateSurveyContentIds(createSurvey([]), mockDb),
    ).rejects.toThrow(BadRequestError);
  });

  it.each([1.5, 'abc', '1_000', {}, 1e300])(
    'rejects invalid ID: %p',
    async (id) => {
      await expect(
        validateSurveyContentIds(createSurvey([{ id }]), mockDb),
      ).rejects.toThrow(BadRequestError);
    },
  );
});
