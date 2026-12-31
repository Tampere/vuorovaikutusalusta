import { Survey } from '@interfaces/survey';
import { BadRequestError } from '@src/error';
import pgPromise from 'pg-promise';

/** Queries for getting the survey that each existing row belongs to */
const ownerQueries = {
  survey_page: `SELECT id, survey_id FROM data.survey_page`,
  page_section: `
    SELECT ps.id, sp.survey_id
    FROM data.page_section ps
    LEFT JOIN data.survey_page sp ON sp.id = ps.survey_page_id`,
  option: `
    SELECT o.id, sp.survey_id
    FROM data.option o
    LEFT JOIN data.page_section ps ON ps.id = o.section_id
    LEFT JOIN data.survey_page sp ON sp.id = ps.survey_page_id`,
  option_group: `
    SELECT og.id, sp.survey_id
    FROM data.option_group og
    LEFT JOIN data.page_section ps ON ps.id = og.section_id
    LEFT JOIN data.survey_page sp ON sp.id = ps.survey_page_id`,
};

type ContentTable = keyof typeof ownerQueries;

/** The parts of any section type that can contain IDs */
interface SectionContent {
  id?: unknown;
  options?: { id?: unknown }[];
  groups?: { id?: unknown; options?: { id?: unknown }[] }[];
  subQuestions?: SectionContent[];
  followUpSections?: SectionContent[];
}

/** Gets given sections along with all their subquestions and follow-up sections */
function flattenSections(sections: SectionContent[]): SectionContent[] {
  return (sections ?? [])
    .filter(Boolean)
    .flatMap((section) => [
      section,
      ...flattenSections(section.subQuestions),
      ...flattenSections(section.followUpSections),
    ]);
}

/** Picks the IDs that may refer to existing rows. New content has either no ID or a negative temporary ID. */
function getExistingIds(ids: unknown[]) {
  return ids
    .filter((id) => id != null)
    .map((id) => {
      const numericId = Number(id);
      if (!Number.isSafeInteger(numericId)) {
        throw new BadRequestError('Survey content has an invalid ID');
      }
      return numericId;
    })
    .filter((id) => id >= 0);
}

/**
 * Checks that all pages, sections, options and option groups referred to in the survey belong to that survey.
 * Saving a survey updates rows by their ID, so without this check it could modify the content of other surveys.
 *
 * IDs of already deleted rows are accepted, because the content might have been deleted in another browser tab.
 * IDs that have never been in use are not accepted, as they would be later given to the content of some other survey.
 * @param survey Survey to be saved
 * @param conn Database connection or transaction
 */
export async function validateSurveyContentIds(
  survey: Pick<Survey, 'id' | 'pages'>,
  conn: pgPromise.IBaseProtocol<{}>,
) {
  const sections = flattenSections(
    survey.pages.flatMap((page) => page.sections as SectionContent[]),
  );
  const groups = sections.flatMap((section) =>
    (section.groups ?? []).filter(Boolean),
  );
  const options = [...sections, ...groups].flatMap((parent) =>
    (parent.options ?? []).filter(Boolean),
  );

  const ids: Record<ContentTable, unknown[]> = {
    survey_page: survey.pages.map((page) => page.id),
    page_section: [
      ...sections.map((section) => section.id),
      // Page conditions refer to sections by their ID
      ...survey.pages.flatMap((page) => Object.keys(page.conditions ?? {})),
    ],
    option: options.map((option) => option.id),
    option_group: groups.map((group) => group.id),
  };

  for (const [table, ownerQuery] of Object.entries(ownerQueries)) {
    const existingIds = getExistingIds(ids[table as ContentTable]);
    if (!existingIds.length) {
      continue;
    }
    const invalidIds = await conn.manyOrNone<{ id: string }>(
      `SELECT ids.id
      FROM unnest($(existingIds)::bigint[]) AS ids (id)
      LEFT JOIN (${ownerQuery}) AS content ON content.id = ids.id
      WHERE
        (content.id IS NOT NULL AND content.survey_id IS DISTINCT FROM $(surveyId))
        OR ids.id > (SELECT last_value FROM data.${table}_id_seq)`,
      { existingIds, surveyId: survey.id },
    );
    if (invalidIds.length) {
      throw new BadRequestError(
        `Content does not belong to survey ${survey.id}: ${table} ${invalidIds
          .map(({ id }) => id)
          .join(', ')}`,
      );
    }
  }
}
