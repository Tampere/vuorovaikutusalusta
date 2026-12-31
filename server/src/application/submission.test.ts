import { AnswerEntry, GeoBudgetingAnswer } from '@interfaces/survey';
import { createMockGeoBudgetingQuestion } from '@tests/data/survey';
import { BadRequestError, NotFoundError } from '../error';

jest.mock('@src/database');
jest.mock('@src/logger');

import { getDb } from '@src/database';
import {
  answerEntriesToRows,
  dbAnswerEntriesToAnswerEntries,
  getAnswerEntries,
  getTimestamp,
  validateGeoBudgetingEntries,
} from './submission';

const question = createMockGeoBudgetingQuestion(10);

function placement(
  targetKey: string,
  coordinates: [number, number] = [327000, 6823000],
): GeoBudgetingAnswer {
  return {
    targetKey,
    geometry: {
      type: 'Feature',
      geometry: { type: 'Point', coordinates },
      properties: {},
      crs: { type: 'name', properties: { name: 'EPSG:3067' } },
    },
    mapLayers: [1, 2],
  };
}

function entry(
  value: GeoBudgetingAnswer[],
  sectionId = question.id,
): AnswerEntry<'geo-budgeting'> {
  return { sectionId, type: 'geo-budgeting', value };
}

describe('validateGeoBudgetingEntries', () => {
  const mockDb = getDb() as jest.Mocked<ReturnType<typeof getDb>>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.manyOrNone.mockResolvedValue([
      { id: question.id, details: question },
    ]);
  });

  it('accepts answers within the budget', async () => {
    await expect(
      validateGeoBudgetingEntries([
        entry([
          placement('target-bench'),
          placement('target-tree'),
          placement('target-sign'),
          placement('target-sign'),
        ]),
      ]),
    ).resolves.toBeUndefined();
  });

  it('accepts answers using exactly the whole budget', async () => {
    await expect(
      validateGeoBudgetingEntries([
        entry([placement('target-tree'), placement('target-tree')]),
      ]),
    ).resolves.toBeUndefined();
  });

  it('skips the database when there are no geo-budgeting answers', async () => {
    await validateGeoBudgetingEntries([
      { sectionId: 1, type: 'free-text', value: 'text' },
    ]);
    expect(mockDb.manyOrNone).not.toHaveBeenCalled();
  });

  it('rejects answers over the budget', async () => {
    await expect(
      validateGeoBudgetingEntries([
        entry([
          placement('target-tree'),
          placement('target-tree'),
          placement('target-bench'),
        ]),
      ]),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects unknown targets', async () => {
    await expect(
      validateGeoBudgetingEntries([entry([placement('removed-target')])]),
    ).rejects.toThrow(BadRequestError);
  });

  it('rejects geometries other than points', async () => {
    const line = {
      ...placement('target-bench'),
      geometry: {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
        properties: {},
      },
    } as unknown as GeoBudgetingAnswer;
    await expect(validateGeoBudgetingEntries([entry([line])])).rejects.toThrow(
      BadRequestError,
    );
  });

  it('rejects answers to sections that are not geo-budgeting questions', async () => {
    mockDb.manyOrNone.mockResolvedValue([]);
    await expect(
      validateGeoBudgetingEntries([entry([placement('target-bench')], 999)]),
    ).rejects.toThrow(BadRequestError);
  });

  it('validates follow-up questions too', async () => {
    const followUp = { ...createMockGeoBudgetingQuestion(11), totalBudget: 10 };
    mockDb.manyOrNone.mockResolvedValue([
      { id: question.id, details: question },
      { id: followUp.id, details: followUp },
    ]);
    await expect(
      validateGeoBudgetingEntries([
        entry([placement('target-bench')]),
        entry([placement('target-bench')], followUp.id),
      ]),
    ).rejects.toThrow(BadRequestError);
  });
});

describe('geo-budgeting answer rows', () => {
  it('stores one row per placement and restores the answer with crs and map layers', () => {
    const value = [
      placement('target-bench', [1, 2]),
      placement('target-tree', [3, 4]),
    ];
    const rows = answerEntriesToRows(5, [entry(value)]);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      submission_id: 5,
      section_id: question.id,
      value_text: 'target-bench',
      value_geometry: { type: 'Point', coordinates: [1, 2] },
      map_layers: [1, 2],
    });

    const restored = dbAnswerEntriesToAnswerEntries(
      rows.map((row, index) => ({
        ...row,
        id: index + 1,
        section_type: 'geo-budgeting',
        value_geometry: row.value_geometry as GeoJSON.Point,
      })),
    );
    expect(restored).toEqual([entry(value)]);
  });

  it('stores no rows for an empty answer', () => {
    expect(answerEntriesToRows(5, [entry([])])).toEqual([]);
  });
});

describe('submission access is limited to the given survey', () => {
  const mockDb = getDb() as jest.Mocked<ReturnType<typeof getDb>>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.manyOrNone.mockResolvedValue([]);
    mockDb.oneOrNone.mockResolvedValue(null);
  });

  it('queries answers and personal info with the survey ID', async () => {
    await expect(getAnswerEntries(1, 20, true)).resolves.toEqual([]);

    const [answerQuery, answerParams] = mockDb.manyOrNone.mock.calls[0];
    expect(answerQuery).toContain('s.id = $1 AND s.survey_id = $2');
    expect(answerParams).toEqual([20, 1]);

    const [infoQuery, infoParams] = mockDb.oneOrNone.mock.calls[0];
    expect(infoQuery).toContain(
      's.id = $(submissionId) AND s.survey_id = $(surveyId)',
    );
    expect(infoParams).toMatchObject({ surveyId: 1, submissionId: 20 });
  });

  it('responds with not found if the submission is not in the survey', async () => {
    await expect(getTimestamp(1, 20)).rejects.toThrow(NotFoundError);
    expect(mockDb.oneOrNone.mock.calls[0][1]).toEqual([20, 1]);
  });
});
