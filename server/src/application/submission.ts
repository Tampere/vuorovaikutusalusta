import {
  AnswerEntry,
  LanguageCode,
  MapQuestionAnswer,
  Submission,
  SurveyGeoBudgetingQuestion,
  SurveyMapSubQuestionAnswer,
  SurveyPageSection,
} from '@interfaces/survey';
import {
  encryptionKey,
  getColumnSet,
  getDb,
  getGeoJSONColumn,
  getMultiInsertQuery,
} from '@src/database';
import {
  BadRequestError,
  InternalServerError,
  NotFoundError,
} from '@src/error';
import logger from '@src/logger';
import { assertNever } from '@src/utils';
import { LineString, Point, Polygon } from 'geojson';
import { GeoJSONWithCRS } from '@interfaces/geojson';
import { findTarget, getUsedBudget } from './geoBudget';

/**
 * DB row of table data.answer_entry
 */
interface DBAnswerEntry {
  id?: number;
  submission_id: number;
  section_id: number;
  value_text: string;
  value_numeric: number;
  value_option_id: number;
  value_geometry: GeoJSON.Geometry;
  value_json: unknown;
  parent_entry_id: number;
  value_file: string;
  value_file_name: string;
  map_layers: number[];
}

interface DBSubmission {
  id: number;
  created_at: Date;
  updated_at: Date;
}

/**
 * Temporary entry row object for inserting subquestion answers properly attached to the parent entry
 */
type DBAnswerEntryWithSubQuestionAnswers = DBAnswerEntry & {
  subQuestionAnswers?: SurveyMapSubQuestionAnswer[];
};

/**
 * Helper function for creating answer entry column set for database queries
 */
const answerEntryColumnSet = (inputSRID: number) =>
  getColumnSet<DBAnswerEntry>('answer_entry', [
    'submission_id',
    'section_id',
    'value_text',
    'value_option_id',
    getGeoJSONColumn('value_geometry', inputSRID),
    'value_numeric',
    {
      name: 'value_json',
      cast: 'json',
    },
    'parent_entry_id',
    'value_file',
    'value_file_name',
    'map_layers',
  ]);

/**
 * Validates given answer entries. Rejects the request if any of the entries is invalid, i.e. exceeds answer limits.
 * @param answerEntries Answer entries to validate
 */
async function validateEntriesByAnswerLimits(answerEntries: AnswerEntry[]) {
  // Get all questions that have answer limits from db
  const limitedQuestions = await getDb().manyOrNone<{
    id: number;
    min: number;
    max: number;
  }>(
    `SELECT
      id,
      details->'answerLimits'->'min' as min,
      details->'answerLimits'->'max' as max
    FROM data.page_section
    WHERE
      id = ANY ($1) AND
      details->'answerLimits' IS NOT NULL AND
      predecessor_section = NULL`,
    [answerEntries.map((entry) => entry.sectionId)],
  );
  // Validate each entry against the question answer limits
  answerEntries.forEach((entry) => {
    const question = limitedQuestions.find((q) => q.id === entry.sectionId);
    if (question) {
      const min = question.min;
      const max = question.max;
      if (entry.type === 'multi-matrix') {
        entry.value.some((answerRowValues) => {
          // Don't validate if empty answer is allowed and used
          if (answerRowValues.length === 1 && answerRowValues[0] === '-1') {
            return false;
          }
          const answerCount = answerRowValues.length;
          return (
            (min != null && answerCount < min) ||
            (max != null && answerCount > max)
          );
        });
      } else {
        const answerCount: number = (entry.value as (number | string)[]).length;
        if (
          (min != null && answerCount < min) ||
          (max != null && answerCount > max)
        ) {
          throw new BadRequestError(
            `Answer for question ${entry.sectionId} must have between ${min} and ${max} selections`,
          );
        }
      }
    }
  });
}

/**
 * Validate answer entries to contain answers required questions
 * Disregard follow-up questions as they are conditionally answered
 * @param answerEntries Answer entries to validate
 */
async function validateEntriesByIsRequired(answerEntries: AnswerEntry[]) {
  // Get all questions that are required from db
  const requiredQuestions = await getDb().manyOrNone<{
    id: number;
  }>(
    `SELECT
      id
    FROM data.page_section
    WHERE
      id = ANY ($1) AND
      (details->>'isRequired')::boolean AND
      predecessor_section = NULL`,
    [answerEntries.map((entry) => entry.sectionId)],
  );

  // Check if there is a non-null answer for each required question
  requiredQuestions.forEach((question) => {
    if (
      !answerEntries.find(
        (entry) =>
          entry.value != null &&
          (typeof entry.value !== 'string' || entry.value !== '') &&
          entry.sectionId === question.id,
      )
    ) {
      throw new BadRequestError(
        `Answer for question ${question.id} is required`,
      );
    }
  });
}

interface DBPersonalInfo {
  id?: number;
  submission_id: number;
  section_id: number;
  name: string;
  email: string;
  phone: string;
  address: string;
  custom: (string | null)[];
}

/** Encrypt and save personal info question answers to database */
async function savePersonalInfo(personalInfo: DBPersonalInfo) {
  await getDb().any(
    `
    INSERT INTO data.personal_info (submission_id, section_id, name, email, phone, address, custom)
    VALUES
      ($(submission_id),
      $(section_id),
      pgp_sym_encrypt($(name), $(encryptionKey)),
      pgp_sym_encrypt($(email), $(encryptionKey)),
      pgp_sym_encrypt($(phone), $(encryptionKey)),
      pgp_sym_encrypt($(address), $(encryptionKey)),
      pgp_sym_encrypt($(custom)::text, $(encryptionKey))
  );`,
    { ...personalInfo, encryptionKey },
  );
}

/** Get decrypted personal info question answer for a submission of the given survey from database */
async function getPersonalInfo(
  surveyId: number,
  submissionId: number,
): Promise<AnswerEntry<'personal-info'> | null> {
  const result = await getDb().oneOrNone<DBPersonalInfo>(
    `
    SELECT
      pi.submission_id,
      pi.section_id,
      pgp_sym_decrypt(pi.name, $(encryptionKey)) as name,
      pgp_sym_decrypt(pi.email, $(encryptionKey)) as email,
      pgp_sym_decrypt(pi.phone, $(encryptionKey)) as phone,
      pgp_sym_decrypt(pi.address, $(encryptionKey)) as address,
      pgp_sym_decrypt(pi.custom, $(encryptionKey))::text[] as custom
    FROM data.personal_info pi
    INNER JOIN data.submission s ON s.id = pi.submission_id
    WHERE s.id = $(submissionId) AND s.survey_id = $(surveyId);
  `,
    { surveyId, submissionId, encryptionKey },
  );

  if (!result) {
    return null;
  }

  return {
    type: 'personal-info',
    sectionId: result.section_id,
    value: {
      name: result.name,
      email: result.email,
      phone: result.phone,
      address: result.address,
      custom: result.custom,
    },
  } as AnswerEntry<'personal-info'>;
}

/**
 * Check if given answer entries are valid.
 * @param answerEntries Answer entries to validate
 */
/**
 * Validates geo-budgeting answers against their questions: every placement must be a point of an existing target,
 * and the placements must fit in the total budget. Applies to follow-up questions as well.
 * @param answerEntries Answer entries to validate
 */
export async function validateGeoBudgetingEntries(
  answerEntries: AnswerEntry[],
) {
  const geoBudgetingEntries = answerEntries.filter(
    (entry): entry is AnswerEntry<'geo-budgeting'> =>
      entry.type === 'geo-budgeting',
  );
  if (!geoBudgetingEntries.length) {
    return;
  }

  const questions = await getDb().manyOrNone<{
    id: number;
    details: Pick<SurveyGeoBudgetingQuestion, 'totalBudget' | 'targets'>;
  }>(
    `SELECT id, details
    FROM data.page_section
    WHERE id = ANY ($1) AND type = 'geo-budgeting'`,
    [geoBudgetingEntries.map((entry) => entry.sectionId)],
  );

  geoBudgetingEntries.forEach((entry) => {
    const question = questions.find(
      (question) => question.id === entry.sectionId,
    )?.details;
    if (!question) {
      throw new BadRequestError(
        `Question ${entry.sectionId} is not a geo-budgeting question`,
      );
    }
    if (!Array.isArray(entry.value)) {
      throw new BadRequestError(
        `Answer for question ${entry.sectionId} must be an array`,
      );
    }
    entry.value.forEach((placement) => {
      if (!findTarget(question, placement?.targetKey)) {
        throw new BadRequestError(
          `Answer for question ${entry.sectionId} has an unknown target`,
        );
      }
      if (placement.geometry?.geometry?.type !== 'Point') {
        throw new BadRequestError(
          `Answer for question ${entry.sectionId} must only contain points`,
        );
      }
    });
    if (getUsedBudget(question, entry.value) > (question.totalBudget ?? 0)) {
      throw new BadRequestError(
        `Answer for question ${entry.sectionId} exceeds the total budget`,
      );
    }
  });
}

async function validateEntries(answerEntries: AnswerEntry[]) {
  await Promise.all([
    validateEntriesByAnswerLimits(answerEntries),
    validateEntriesByIsRequired(answerEntries),
    validateGeoBudgetingEntries(answerEntries),
  ]);
}

/**
 * Create a submission and related answer entries
 * @param surveyID Survey ID
 * @param answerEntries Answer entries
 * @param unfinishedToken Token for previous unfinished submission
 * @param unfinished Save as unfinished?
 * @param language Language used when answering the survey
 */
export async function createSurveySubmission(
  surveyID: number,
  answerEntries: AnswerEntry[],
  unfinishedToken: string,
  registrationId: string | null = null,
  unfinished = false,
  language: LanguageCode,
) {
  // Only validate the entries if saving the final submission (not unfinished)
  if (!unfinished) {
    await validateEntries(answerEntries);
  }
  // If unfinished token was provided, delete the old submission and pick the old "created at" timestamp
  const oldRow = await getDb().tx(async (t) => {
    const result = await t.oneOrNone<{ submissionId: number }>(
      `
      SELECT id AS "submissionId" FROM data.submission WHERE unfinished_token = $1;
    `,
      [unfinishedToken],
    );
    if (!result?.submissionId) {
      return null;
    }
    await t.any(`DELETE FROM data.answer_entry WHERE submission_id = $1`, [
      result.submissionId,
    ]);
    await t.any(`DELETE FROM data.personal_info WHERE submission_id = $1`, [
      result.submissionId,
    ]);
    return t.oneOrNone<{ created_at: Date }>(
      'DELETE FROM data.submission WHERE unfinished_token = $1 RETURNING created_at',
      [unfinishedToken],
    );
  });

  // Create a new submission row - if unfinished, create a new unfinished token or use the old one if it exists
  const submissionRow = await getDb().one<{
    id: number;
    unfinished_token?: string;
    updated_at: Date;
  }>(
    !unfinished
      ? `
    INSERT INTO data.submission (survey_id, created_at, language, registration_id) VALUES (
      $1,
      COALESCE($2, NOW()),
      $4,
      $5
    ) RETURNING id, updated_at;
  `
      : `
    INSERT INTO data.submission (survey_id, created_at, unfinished_token, language, registration_id) VALUES (
        $1,
        COALESCE($2, NOW()),
        COALESCE($3, gen_random_uuid()),
        $4,
        $5
    ) RETURNING id, unfinished_token, updated_at;`,
    [
      surveyID,
      oldRow?.created_at ?? null,
      unfinishedToken ?? null,
      language,
      registrationId,
    ],
  );

  if (!submissionRow) {
    logger.error(
      `Error while creating submission for survey with id: ${surveyID}, answer entries: ${answerEntries}`,
    );
    throw new InternalServerError(`Error while creating submission for survey`);
  }

  const { id, unfinished_token, updated_at } = submissionRow;

  // Save personal info separately
  const personalInfo = answerEntries.find(
    (entry) => entry.type === 'personal-info',
  );
  if (personalInfo) {
    await savePersonalInfo({
      ...personalInfo.value,
      submission_id: id,
      section_id: personalInfo.sectionId,
    });
  }

  const entryRows = answerEntriesToRows(id, answerEntries);
  const inputSRID = getSRIDFromEntries(answerEntries);
  const submissionStatus = {
    id,
    // Timestamp of the submission = timestamp of the last update
    timestamp: updated_at,
    // If the submission was unfinished, return the newly created token
    unfinishedToken: unfinished ? unfinished_token : null,
  };

  if (entryRows.length === 0) {
    if (personalInfo) {
      return submissionStatus;
    }
    throw new BadRequestError(`Invalid submission with no answers.`);
  }

  // While inserting the entries, pick all entry IDs for linking subquestion answers where needed
  const entryIds = await getDb().manyOrNone<{ id: number }>(
    `${getMultiInsertQuery(
      entryRows,
      answerEntryColumnSet(inputSRID),
    )} RETURNING id;`,
  );

  // Insert subquestion answers for the newly created entries
  await Promise.all(
    entryRows.map(async (entry, index) => {
      // Skip all entries that don't have subquestion answers
      if (!entry.subQuestionAnswers?.length) {
        return;
      }
      // Find the parent answer entry ID
      const entryId = entryIds[index].id;
      // Generate rows for subquestion answers with the parent entry ID
      const subQuestionAnswerRows = answerEntriesToRows(
        id,
        entry.subQuestionAnswers as AnswerEntry[],
        entryId,
      );
      // Insert the rows
      await getDb().manyOrNone<{ id: number }>(
        getMultiInsertQuery(
          subQuestionAnswerRows,
          answerEntryColumnSet(inputSRID),
        ),
      );
    }),
  );

  return {
    id,
    // Timestamp of the submission = timestamp of the last update
    timestamp: updated_at,
    // If the submission was unfinished, return the newly created token
    unfinishedToken: unfinished ? unfinished_token : null,
  };
}

/**
 * Parse SRID information from geometry entries
 * @param submissionEntries
 * @returns SRID describing the coordinate reference system in which the geometry entries are described in
 */
function getSRIDFromEntries(submissionEntries: AnswerEntry[]) {
  const geometryEntry = submissionEntries.find(
    (entry): entry is AnswerEntry<'map' | 'geo-budgeting'> =>
      (entry.type === 'map' || entry.type === 'geo-budgeting') &&
      entry.value.length > 0,
  );
  if (!geometryEntry) return null;

  const geometry = geometryEntry.value[0]?.geometry as GeoJSONWithCRS & {
    geometry?: GeoJSONWithCRS;
  };
  const crsName =
    geometry?.crs?.properties?.name ??
    geometry?.geometry?.crs?.properties?.name;
  return crsName ? parseInt(crsName.split(':')[1]) : null;
}

/**
 * Convert array of entries into db row entries
 * @param submissionID
 * @param submission
 * @returns DBAnswerEntry, object describing a single row of the table data.answer_entry
 */
export function answerEntriesToRows(
  submissionID: number,
  submissionEntries: AnswerEntry[],
  parentEntryId: number = null,
) {
  return submissionEntries.reduce((entries, entry) => {
    let newEntries: DBAnswerEntryWithSubQuestionAnswers[];

    switch (entry.type) {
      case 'free-text':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: entry.value,
            value_option_id: null,
            value_geometry: null,
            value_numeric: null,
            value_json: null,
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'radio':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: typeof entry.value === 'string' ? entry.value : null,
            value_option_id:
              typeof entry.value === 'number' ? entry.value : null,
            value_geometry: null,
            value_numeric: null,
            value_json: null,
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'checkbox':
      case 'grouped-checkbox':
      case 'categorized-checkbox':
        newEntries =
          entry.value.length !== 0
            ? [
                ...entry.value.map((value) => {
                  return {
                    submission_id: submissionID,
                    section_id: entry.sectionId,
                    parent_entry_id: parentEntryId,
                    value_text: typeof value === 'string' ? value : null,
                    value_option_id: typeof value === 'number' ? value : null,
                    value_geometry: null,
                    value_numeric: null,
                    value_json: null,
                    value_file: null,
                    value_file_name: null,
                    map_layers: null,
                  };
                }),
              ]
            : [
                {
                  submission_id: submissionID,
                  section_id: entry.sectionId,
                  parent_entry_id: parentEntryId,
                  value_text: null,
                  value_option_id: null,
                  value_geometry: null,
                  value_numeric: null,
                  value_json: null,
                  value_file: null,
                  value_file_name: null,
                  map_layers: null,
                },
              ];
        break;
      case 'numeric':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: entry.value,
            value_json: null,
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'map':
        newEntries = entry.value.map((value) => {
          return {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: value.geometry?.geometry,
            value_numeric: null,
            value_json: null,
            value_file: null,
            value_file_name: null,
            map_layers: value.mapLayers,
            // Save subquestion answers under the entry for inserting them with correct parent entry ID later on
            subQuestionAnswers: value.subQuestionAnswers,
          };
        }, []);

        break;
      case 'sorting':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: null,
            value_json: JSON.stringify(entry.value),
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'slider':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: entry.value,
            value_json: null,
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'matrix':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: null,
            value_json: JSON.stringify(entry.value),
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'multi-matrix':
        newEntries = [
          {
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: null,
            value_json: JSON.stringify(entry.value),
            value_file: null,
            value_file_name: null,
            map_layers: null,
          },
        ];
        break;
      case 'attachment':
        newEntries =
          entry.value?.map((value) => ({
            submission_id: submissionID,
            section_id: entry.sectionId,
            parent_entry_id: parentEntryId,
            value_text: null,
            value_option_id: null,
            value_geometry: null,
            value_numeric: null,
            value_json: null,
            value_file: value.fileString,
            value_file_name: value.fileName,
            map_layers: null,
          })) ?? [];
        break;
      case 'geo-budgeting':
        // One row per placed target, referencing the target by its key
        newEntries = entry.value.map((value) => ({
          submission_id: submissionID,
          section_id: entry.sectionId,
          parent_entry_id: parentEntryId,
          value_text: value.targetKey,
          value_option_id: null,
          value_geometry: value.geometry?.geometry,
          value_numeric: null,
          value_json: null,
          value_file: null,
          value_file_name: null,
          map_layers: value.mapLayers ?? [],
        }));
        break;
      case 'personal-info':
        break;
      default:
        assertNever(entry);
    }

    return [...entries, ...(newEntries ?? [])];
  }, [] as DBAnswerEntryWithSubQuestionAnswers[]);
}

export function dbAnswerEntriesToAnswerEntries(
  rows: (DBAnswerEntry & {
    section_type: SurveyPageSection['type'];
    // value_feature: GeoJSONWithCRS<Feature<Point | LineString | Polygon>>;
    value_geometry: Point | LineString | Polygon;
  })[],
  parentEntryId: number = null,
) {
  return rows
    .filter((row) => row.parent_entry_id === parentEntryId)
    .reduce((entries, row) => {
      switch (row.section_type) {
        case 'free-text': {
          entries.push({
            sectionId: row.section_id,
            type: 'free-text',
            value: row.value_text,
          });
          break;
        }
        case 'radio': {
          entries.push({
            sectionId: row.section_id,
            type: 'radio',
            value: row.value_text || row.value_option_id,
          });
          break;
        }
        case 'checkbox': {
          // Try to find an existing entry for this section
          let entry = entries.find(
            (entry): entry is AnswerEntry & { type: 'checkbox' } =>
              entry.sectionId === row.section_id,
          );
          // If the entry doesn't exist, create it
          if (
            !entry &&
            (entry = { sectionId: row.section_id, type: 'checkbox', value: [] })
          ) {
            entries.push(entry);
          }
          const value = row.value_text || row.value_option_id;
          if (value != null) {
            entry.value.push(value);
          }
          break;
        }
        case 'grouped-checkbox': {
          // Try to find an existing entry for this section
          let entry = entries.find(
            (entry): entry is AnswerEntry & { type: 'grouped-checkbox' } =>
              entry.sectionId === row.section_id,
          );
          // If the entry doesn't exist, create it
          if (
            !entry &&
            (entry = {
              sectionId: row.section_id,
              type: 'grouped-checkbox',
              value: [],
            })
          ) {
            entries.push(entry);
          }
          if (row.value_option_id) {
            entry.value.push(row.value_option_id);
          }
          break;
        }
        case 'categorized-checkbox': {
          // Try to find an existing entry for this section
          let entry = entries.find(
            (entry): entry is AnswerEntry<'categorized-checkbox'> =>
              entry.sectionId === row.section_id,
          );
          // If the entry doesn't exist, create it
          if (
            !entry &&
            (entry = {
              sectionId: row.section_id,
              type: 'categorized-checkbox',
              value: [],
              filters: [],
            })
          ) {
            entries.push(entry);
          }
          const value = row.value_option_id;
          if (value != null) {
            entry.value.push(value);
          }
          break;
        }
        case 'numeric': {
          entries.push({
            sectionId: row.section_id,
            type: 'numeric',
            value: row.value_numeric,
          });
          break;
        }
        case 'map': {
          // Try to find an existing entry for this section
          let entry = entries.find(
            (entry): entry is AnswerEntry & { type: 'map' } =>
              entry.sectionId === row.section_id,
          );
          // If the entry doesn't exist, create it
          if (
            !entry &&
            (entry = {
              sectionId: row.section_id,
              type: 'map',
              value: [],
            })
          ) {
            entries.push(entry);
          }
          const value: MapQuestionAnswer = {
            selectionType:
              row.value_geometry.type === 'Point'
                ? 'point'
                : row.value_geometry.type === 'LineString'
                  ? 'line'
                  : 'area',
            geometry: {
              type: 'Feature',
              geometry: row.value_geometry,
              properties: {},
            },
            mapLayers: row.map_layers,
            // The function should only return map subquestion answers because of filtering - assume the type here
            subQuestionAnswers: dbAnswerEntriesToAnswerEntries(
              rows,
              row.id,
            ) as SurveyMapSubQuestionAnswer[],
          };
          if (value != null) {
            entry.value.push(value);
          }
          break;
        }
        case 'sorting':
          entries.push({
            sectionId: row.section_id,
            type: 'sorting',
            value: row.value_json as number[],
          });
          break;
        case 'slider': {
          entries.push({
            sectionId: row.section_id,
            type: 'slider',
            value: row.value_numeric != null ? Number(row.value_numeric) : null,
          });
          break;
        }
        case 'matrix': {
          entries.push({
            sectionId: row.section_id,
            type: 'matrix',
            value: row.value_json as string[],
          });
          break;
        }
        case 'multi-matrix':
          {
            entries.push({
              sectionId: row.section_id,
              type: 'multi-matrix',
              value: row.value_json as string[][],
            });
          }
          break;
        case 'attachment': {
          entries.push({
            sectionId: row.section_id,
            type: 'attachment',
            value: [
              { fileString: row.value_file, fileName: row.value_file_name },
            ],
          });
          break;
        }
        case 'geo-budgeting': {
          let entry = entries.find(
            (entry): entry is AnswerEntry<'geo-budgeting'> =>
              entry.sectionId === row.section_id,
          );
          if (!entry) {
            entry = {
              sectionId: row.section_id,
              type: 'geo-budgeting',
              value: [],
            };
            entries.push(entry);
          }
          if (row.value_geometry?.type === 'Point' && row.value_text) {
            entry.value.push({
              targetKey: row.value_text,
              geometry: {
                type: 'Feature',
                geometry: row.value_geometry,
                properties: {},
                // Geometries are read from the DB in EPSG:3067
                crs: { type: 'name', properties: { name: 'EPSG:3067' } },
              },
              mapLayers: row.map_layers ?? [],
            });
          }
          break;
        }
        case 'text':
        case 'image':
        case 'document':
          break;
        case 'personal-info':
          break;
        default:
          assertNever(row.section_type);
      }
      return entries;
    }, [] as AnswerEntry[]);
}

/**
 * Get the language used for submitting an unfinished survey
 * @param token
 * @returns LanguageCode
 */
export async function getSurveyAnswerLanguage(token: string) {
  const row = await getDb().oneOrNone<{ language: LanguageCode }>(
    `
    SELECT language FROM data.submission WHERE submission.unfinished_token = $1;
  `,
    [token],
  );

  return row?.language;
}

/**
 * Gets unfinished answer entries for given token.
 * @param token Unfinished token
 * @returns Answer entries for the submission
 */
export async function getUnfinishedAnswerEntries(token: string) {
  const { id: submissionId, survey_id: surveyId } = await getDb().oneOrNone<{
    id: number;
    survey_id: number;
  }>(`SELECT id, survey_id FROM data.submission WHERE unfinished_token = $1`, [
    token,
  ]);

  if (!submissionId) {
    throw new NotFoundError(`Token not found`);
  }

  const rows = await getDb()
    .manyOrNone<
      DBAnswerEntry & {
        section_type: SurveyPageSection['type'];
        parent_section?: number;
        value_geometry: Point | LineString | Polygon;
      }
    >(
      `
    SELECT
      ae.id,
      ae.submission_id,
      ae.section_id,
      ae.parent_entry_id,
      ae.value_text,
      ae.value_option_id,
      public.ST_AsGeoJSON(public.ST_Transform(ae.value_geometry, 3067))::json as value_geometry,
      ae.value_numeric,
      ae.value_json,
      ae.value_file,
      ae.value_file_name,
      ae.map_layers,
      ps.type AS section_type,
      ps.parent_section AS parent_section
    FROM
      data.submission s
      INNER JOIN data.answer_entry ae ON ae.submission_id = s.id
      INNER JOIN data.page_section ps ON ps.id = ae.section_id
    WHERE s.unfinished_token = $1
  `,
      [token],
    )
    .catch(() => {
      throw new BadRequestError(`Invalid token`);
    });

  const personalInfo = await getPersonalInfo(surveyId, submissionId);

  return [
    ...(rows ? dbAnswerEntriesToAnswerEntries(rows) : []),
    ...(personalInfo ? [personalInfo] : []),
  ];
}

/**
 * Gets answer entries for given submission ID, if it belongs to the given survey.
 * @param surveyId Survey ID
 * @param submissionId Submission ID
 * @param withPersonalInfo Should personal information be included
 * @returns Answer entries
 */
export async function getAnswerEntries(
  surveyId: number,
  submissionId: number,
  withPersonalInfo: boolean = false,
) {
  const rows = await getDb().manyOrNone<
    DBAnswerEntry & {
      section_type: SurveyPageSection['type'];
      parent_section?: number;
      value_geometry: Point | LineString | Polygon;
    }
  >(
    `
    SELECT
      ae.id,
      ae.submission_id,
      ae.section_id,
      ae.parent_entry_id,
      ae.value_text,
      ae.value_option_id,
      public.ST_AsGeoJSON(public.ST_Transform(ae.value_geometry, 3067))::json as value_geometry,
      ae.value_numeric,
      ae.value_json,
      ae.value_file,
      ae.value_file_name,
      ae.map_layers,
      ps.type AS section_type,
      ps.parent_section AS parent_section
    FROM
      data.submission s
      INNER JOIN data.answer_entry ae ON ae.submission_id = s.id
      INNER JOIN data.page_section ps ON ps.id = ae.section_id
      INNER JOIN data.survey_page sp ON sp.id = ps.survey_page_id
    WHERE s.id = $1 AND s.survey_id = $2
    ORDER BY sp.idx, ps.idx ASC
  `,
    [submissionId, surveyId],
  );

  const personalInfo = withPersonalInfo
    ? await getPersonalInfo(surveyId, submissionId)
    : null;

  return [
    ...dbAnswerEntriesToAnswerEntries(rows),
    ...(personalInfo ? [personalInfo] : []),
  ];
}

/**
 * Get timestamp of the given submission (=updated at).
 * Throws a not found error if the submission doesn't belong to the given survey.
 * @param surveyId Survey ID
 * @param submissionId Submission ID
 * @returns Timestamp
 */
export async function getTimestamp(surveyId: number, submissionId: number) {
  const row = await getDb().oneOrNone<{ updated_at: Date }>(
    `SELECT updated_at FROM data.submission WHERE id = $1 AND survey_id = $2`,
    [submissionId, surveyId],
  );
  if (!row) {
    throw new NotFoundError(
      `Submission with ID ${submissionId} not found in survey ${surveyId}`,
    );
  }
  return row.updated_at;
}

/**
 * Gets all finished submissions (with all answer entries) for a given survey ID
 * @param surveyId Survey ID
 * @returns Submissions
 */
export async function getSubmissionsForSurvey(
  surveyId: number,
  withPersonalInfo = false,
) {
  const rows = await getDb().manyOrNone<DBSubmission & DBAnswerEntry>(
    `SELECT
      s.updated_at,
      ae.id,
      ae.submission_id,
      ae.section_id,
      ae.parent_entry_id,
      ae.value_text,
      ae.value_option_id,
      public.ST_AsGeoJSON(public.ST_Transform(ae.value_geometry, 3067))::json as value_geometry,
      ae.value_numeric,
      ae.value_json,
      ae.value_file,
      ae.value_file_name,
      ae.map_layers,
      ps.type AS section_type,
      ps.parent_section AS parent_section
    FROM
      data.submission s
      INNER JOIN data.answer_entry ae ON ae.submission_id = s.id
      INNER JOIN data.page_section ps ON ps.id = ae.section_id
      INNER JOIN data.survey_page sp ON sp.id = ps.survey_page_id
    WHERE s.survey_id = $(surveyId) AND s.unfinished_token IS NULL
    ORDER BY updated_at, sp.idx, ps.idx;`,
    { surveyId },
  );

  const personalInfoRows = withPersonalInfo
    ? await getDb().manyOrNone<DBPersonalInfo & DBSubmission>(
        `SELECT
          s.updated_at,
          s.id as submission_id,
          pi.section_id,
          pgp_sym_decrypt(pi.name, $(encryptionKey)) as name,
          pgp_sym_decrypt(pi.email, $(encryptionKey)) as email,
          pgp_sym_decrypt(pi.phone, $(encryptionKey)) as phone,
          pgp_sym_decrypt(pi.address, $(encryptionKey)) as address,
          pgp_sym_decrypt(pi.custom, $(encryptionKey))::text[] as custom
        FROM data.submission s
        INNER JOIN data.personal_info pi ON pi.submission_id = s.id
        LEFT JOIN data.page_section ps ON ps.id = pi.section_id
        WHERE s.survey_id = $(surveyId) AND s.unfinished_token IS NULL
      `,
        { surveyId, encryptionKey },
      )
    : [];

  const result = [];
  let currentSubmission: {
    id: number;
    timestamp: Date;
    entries: DBAnswerEntry[];
  } | null = null;
  for (const row of rows) {
    if (currentSubmission?.id !== row.submission_id) {
      currentSubmission = {
        id: row.submission_id,
        timestamp: row.updated_at,
        entries: [],
      };
      result.push(currentSubmission);
    }
    currentSubmission.entries.push(row);
  }

  // Then add the personal info to the correct submission object
  for (const personalInfoRow of personalInfoRows) {
    const submission = result.find(
      (sub) => sub.id === personalInfoRow.submission_id,
    );

    const personalInfoData = {
      type: 'personal-info',
      sectionId: personalInfoRow.section_id,
      value: {
        name: personalInfoRow.name,
        email: personalInfoRow.email,
        phone: personalInfoRow.phone,
        address: personalInfoRow.address,
        custom: personalInfoRow.custom,
      },
    };

    if (submission) {
      submission.personalInfo = personalInfoData;
    } else {
      result.push({
        id: personalInfoRow.submission_id,
        timestamp: personalInfoRow.updated_at,
        entries: [],
        personalInfo: personalInfoData,
      });
    }
  }

  return result.map(
    (x) =>
      ({
        id: x.id,
        timestamp: x.timestamp,
        answerEntries: [
          ...dbAnswerEntriesToAnswerEntries(x.entries),
          ...(x.personalInfo ? [x.personalInfo] : []),
        ],
      }) as Submission,
  );
}
