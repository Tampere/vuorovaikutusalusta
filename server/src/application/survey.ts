import {
  Conditions,
  File,
  ImageFile,
  LocalizedText,
  SectionOption,
  SectionOptionCategoryGroup,
  SectionOptionGroup,
  Survey,
  SurveyCategorizedCheckboxQuestion,
  SurveyCheckboxQuestion,
  SurveyEmailInfoItem,
  SurveyFollowUpSection,
  SurveyMapQuestion,
  SurveyMapSubQuestion,
  SurveyPage,
  SurveyPageConditions,
  SurveyPageSection,
  SurveyPageSidebarImageSize,
  SurveyPageSidebarType,
  SurveyRadioQuestion,
  SurveySortingQuestion,
  SurveyTheme,
} from '@interfaces/survey';
import { User } from '@interfaces/user';
import {
  getColumnSet,
  getDb,
  getGeoJSONColumn,
  getMultiInsertQuery,
  getMultiUpdateQuery,
} from '@src/database';
import {
  BadRequestError,
  InternalServerError,
  NotFoundError,
} from '@src/error';
import logger from '@src/logger';

import { isAdmin } from '@src/user';

import { geometryToGeoJSONFeatureCollection } from '@src/mapUtils';
import { compressImage } from '@src/utils';
import { Geometry } from 'geojson';
import pgPromise from 'pg-promise';
import { validateSurveyContentIds } from './surveyContentIds';

const surveySectionCountLimitations: Partial<
  Record<SurveyPageSection['type'], number>
> = {
  'personal-info': 1,
};

const sectionTypesWithOptions: SurveyPageSection['type'][] = [
  'radio',
  'checkbox',
  'categorized-checkbox',
  'sorting',
];

/**
 * Survey's DB model
 */
interface DBSurvey {
  id: number;
  name: string;
  title: LocalizedText;
  subtitle: LocalizedText;
  author: string;
  author_unit: string;
  author_id: string;
  admins: string[];
  map_url: string;
  start_date: Date;
  end_date: Date;
  allow_test_survey: boolean;
  display_privacy_statement: boolean;
  created_at: Date;
  updated_at: Date;
  thanks_page_title: LocalizedText;
  thanks_page_text: LocalizedText;
  thanks_page_image_name: string;
  thanks_page_image_path: string[];
  background_image_name: string;
  background_image_path: string[];
  section_title_color: string;
  email_enabled: boolean;
  email_auto_send_to: string[];
  email_subject: LocalizedText;
  email_body: LocalizedText;
  email_info: SurveyEmailInfoItem[];
  allow_saving_unfinished: boolean;
  localisation_enabled: boolean;
  submission_count?: number;
  email_registration_required: boolean;
  email_include_personal_info: boolean;
  background_image_display_attributions: boolean;
  thanks_image_display_attributions: boolean;
}

/**
 * DB row of the data.survey_page table
 */
interface DBSurveyPage {
  id: number;
  survey_id: number;
  idx: number;
  title: LocalizedText;
  sidebar_type: SurveyPageSidebarType;
  /**
   * IDs of the map layers visible on the page
   * For some reason, pg won't be able to cast number[] to json - the array should be JSON.stringified
   */
  sidebar_map_layers: string;
  sidebar_image_path: string[];
  sidebar_image_name: string;
  sidebar_image_alt_text: LocalizedText;
  sidebar_image_size: SurveyPageSidebarImageSize;
  sidebar_image_attributions: LocalizedText;
  default_map_view: Geometry;
}

/**
 * DB row of the data.page_section
 */
interface DBSurveyPageSection {
  id: number;
  survey_page_id: number;
  type: string;
  title: LocalizedText;
  body: LocalizedText;
  idx: number;
  details: object;
  parent_section: number;
  info: LocalizedText;
  file_name: string;
  file_path: string[];
  predecessor_section: number;
}

/**
 * DB row of table data.option
 */
interface DBSectionOption {
  id?: number;
  idx: number;
  text: LocalizedText;
  section_id: number;
  info?: LocalizedText;
  group_id: number;
}

interface DBSectionCondition {
  id?: number;
  section_id: number;
  survey_page_id: number;
  equals: string;
  less_than: number;
  greater_than: number;
}

/**
 * DB row of table data.option_group
 */
interface DBOptionGroup {
  id?: number;
  idx: number;
  name: LocalizedText;
  section_id: number;
}

/**
 * DB row of table data.option_category
 */
interface DBSectionOptionCategory {
  id: string;
  name: LocalizedText;
  category_group_id: string;
}

/**
 * DB row of table data.option_category_group
 */
interface DBSectionOptionCategoryGroup {
  id: string;
  idx: number;
  name: LocalizedText;
  section_id: number;
}

/**
 * DB row of table data.option_category_assignment
 */
interface DBSectionOptionCategoryAssignment {
  option_id: number;
  category_id: string;
}

/**
 * DB condition row of table data.section_conditions
 */
interface DBAllConditions {
  id: number;
  section_id: number;
  survey_page_id: number;
  equals: string;
  less_than: number;
  greater_than: number;
}

/**
 * Type for join DB query containing survey row and selected page, section, option and category columns.
 */
type DBSurveyJoin = DBSurvey & {
  page_id: number;
  page_title: LocalizedText;
  page_sidebar_type: SurveyPageSidebarType;
  page_sidebar_map_layers: number[];
  page_sidebar_image_path: string[];
  page_sidebar_image_attributions: LocalizedText;
  page_sidebar_image_name: string;
  page_sidebar_image_alt_text: LocalizedText;
  page_sidebar_image_size: SurveyPageSidebarImageSize;
  section_id: number;
  section_title: LocalizedText;
  section_title_color: string;
  section_body: LocalizedText;
  section_type: string;
  section_details: object;
  section_parent_section: number;
  section_predecessor_section: number;
  section_info: LocalizedText;
  section_file_name: string;
  section_file_path: string[];
  option_id: number;
  option_text: LocalizedText;
  option_group_id: number;
  option_info: LocalizedText;
  option_categories?: string[];
  theme_id: number;
  theme_name: string;
  theme_data: SurveyTheme;
  default_map_view: Geometry;
};

/**
 * DB row for survey email registration
 */
interface DBSurveyEmailRegistration {
  survey_id: number;
  email: string;
  id: string;
}

/**
 * Helper function for creating survey page column set for database queries
 */
const surveyPageColumnSet = getColumnSet<DBSurveyPage>('survey_page', [
  'id',
  'survey_id',
  'idx',
  {
    name: 'title',
    cast: 'json',
  },
  'sidebar_type',
  {
    name: 'sidebar_map_layers',
    cast: 'json',
  },
  {
    name: 'sidebar_image_path',
    cast: 'text[]',
  },
  'sidebar_image_name',
  {
    name: 'sidebar_image_alt_text',
    cast: 'json',
  },
  'sidebar_image_size',
  {
    name: 'sidebar_image_attributions',
    cast: 'json',
  },
  getGeoJSONColumn('default_map_view', 3067),
]);

/**
 * Helper function for creating section option column set for database queries
 */
const _sectionOptionColumnSet = getColumnSet<DBSectionOption>('option', [
  'section_id',
  'idx',
  { name: 'text', cast: 'json' },
  { name: 'info', cast: 'json' },
]);

const conditionColumnSet = getColumnSet<DBSectionCondition>(
  'section_conditions',
  [
    { name: 'section_id', cast: 'int' },
    { name: 'survey_page_id', cast: 'int' },
    { name: 'equals', cast: 'int' },
    { name: 'less_than', cast: 'int' },
    { name: 'greater_than', cast: 'int' },
  ],
);

/**
 * Registers a user to a survey if survey email identification is required.
 * If the user is already registered, it returns the existing registration.
 */
export async function registerSubmitterToSurvey(
  surveyId: number,
  email: string,
) {
  const registration = await getDb().oneOrNone<{
    surveyId: string;
    email: string;
    id: string;
  }>(
    `SELECT id, pgp_sym_decrypt(email, $2) AS email, survey_id AS "surveyId"
      FROM data.survey_email_registration
      WHERE survey_id = $1 AND pgp_sym_decrypt(email, $2) = $3`,
    [surveyId, process.env.DATABASE_ENCRYPTION_KEY, email],
  );
  if (registration) {
    return registration;
  }
  return getDb().one<{ surveyId: string; email: string; id: string }>(
    `INSERT INTO data.survey_email_registration (survey_id, email)
      VALUES ($1, pgp_sym_encrypt($2, $3))
      RETURNING survey_id AS "surveyId", pgp_sym_decrypt(email, $3) as email, id
      `,
    [surveyId, email, process.env.DATABASE_ENCRYPTION_KEY],
  );
}

/**
 * Get survey email registration by ID
 */
export async function getSurveyRegistration(id: string) {
  const registration = await getDb().oneOrNone<{
    id: string;
    email: string;
    survey_id: number;
    has_submission: boolean;
  }>(
    `
    SELECT
      ser.id,
      pgp_sym_decrypt(ser.email, $2) AS email,
      ser.survey_id,
      EXISTS (
        SELECT 1 FROM data.submission s WHERE s.registration_id = ser.id AND s.unfinished_token IS NULL
      ) AS has_submission
    FROM data.survey_email_registration ser
    WHERE ser.id = $1
    `,
    [id, process.env.DATABASE_ENCRYPTION_KEY],
  );

  if (!registration) {
    throw new NotFoundError(`Registration token for id ${id} not found`);
  }

  return {
    emai: registration.email,
    surveyId: registration.survey_id,
    id: registration.id,
    hasSubmission: registration.has_submission,
  };
}

/**
 * Get survey email registration by survey ID
 */
export async function getSurveyRegistrationsForSurvey(surveyId: number) {
  const registrations = await getDb().manyOrNone<DBSurveyEmailRegistration>(
    `SELECT id, pgp_sym_decrypt(email, $2), survey_id
      FROM data.survey_email_registration
      WHERE survey_id = $1`,
    [surveyId, process.env.DATABASE_ENCRYPTION_KEY],
  );

  return registrations.map((registration) => ({
    email: registration.email,
    surveyId: registration.survey_id,
    id: registration.id,
  }));
}

export async function validateRegistrationForSubmission(
  surveyId: number,
  registrationId: string,
) {
  // Check that registration exists or throw an error
  const registration = await getSurveyRegistration(registrationId);

  if (registration.surveyId !== surveyId) {
    throw new BadRequestError(
      `Registration with id ${registrationId} does not belong to survey with id ${surveyId}`,
    );
  }

  // Check that no submissions exist for the registration expect submissions with unfinished token
  const submission = await getDb().manyOrNone<{ id: number }>(
    `
    SELECT id FROM data.submission WHERE unfinished_token IS NULL AND survey_id = $1 AND registration_id = $2`,
    [registration.surveyId, registration.id],
  );

  if (submission.length > 0) {
    throw new BadRequestError(
      `Registration with id ${registration.id} already has a submission`,
    );
  }
}

/**
 * Gets the survey with given ID or name from the database.
 * @param params Query parameter (search by ID or name)
 * @returns Requested survey
 */
export async function getPublishedSurvey(
  params: { id: number } | { name: string },
) {
  const rows = await getDb().manyOrNone<DBSurveyJoin>(
    `
    SELECT
      survey_page_section.*,
      option.id as option_id,
      option.text as option_text,
      option.idx as option_idx,
      option.group_id as option_group_id,
      option.info as option_info,
      (
      SELECT array_agg(ca.category_id)
      FROM data.option_category_assignment ca
      LEFT JOIN data.option_category cat ON ca.category_id = cat.id
      WHERE ca.option_id = option.id
      ) as option_categories
    FROM (
      SELECT
        survey_page.*,
        section.id as section_id,
        section.title as section_title,
        section.body as section_body,
        section.type as section_type,
        section.details as section_details,
        section.idx as section_idx,
        section.parent_section as section_parent_section,
        section.info as section_info,
        section.file_name as section_file_name,
        section.file_path as section_file_path,
        section.predecessor_section as section_predecessor_section
      FROM (
        SELECT
          survey.id,
          survey.name,
          survey.title,
          survey.subtitle,
          survey.start_date,
          survey.end_date,
          survey.thanks_page_title,
          survey.thanks_page_text,
          survey.map_url,
          survey.section_title_color,
          survey.background_image_name,
          survey.background_image_path,
          survey.email_enabled,
          survey.allow_saving_unfinished,
          survey.allow_test_survey,
          survey.localisation_enabled,
          survey.thanks_page_image_name,
          survey.thanks_page_image_path,
          survey.display_privacy_statement,
          survey.theme_id,
          survey.email_registration_required,
          survey.background_image_display_attributions,
          survey.thanks_image_display_attributions,
          theme_name,
          theme_data,
          page.id as page_id,
          page.title as page_title,
          page.idx as page_idx,
          page.sidebar_type as page_sidebar_type,
          page.sidebar_map_layers as page_sidebar_map_layers,
          page.sidebar_image_path as page_sidebar_image_path,
          page.sidebar_image_name as page_sidebar_image_name,
          page.sidebar_image_alt_text as page_sidebar_image_alt_text,
          page.sidebar_image_size as page_sidebar_image_size,
          page.sidebar_image_attributions as page_sidebar_image_attributions,
          public.ST_AsGeoJSON(public.ST_Transform(page.default_map_view, 3067))::json as default_map_view
        FROM
          (
            SELECT
              survey.*,
              theme.id as theme_identifier,
              theme.name as theme_name,
              theme.data as theme_data
            FROM data.survey survey
            LEFT JOIN application.theme theme ON survey.theme_id = theme.id
          ) survey
          LEFT JOIN data.survey_page page ON survey.id = page.survey_id
        WHERE ${'id' in params ? `survey.id = $1` : `survey.name = $1`}
      ) AS survey_page
      LEFT JOIN data.page_section section ON survey_page.page_id = section.survey_page_id
    ) AS survey_page_section
    LEFT JOIN data.option option ON survey_page_section.section_id = option.section_id
    ORDER BY
      section_parent_section ASC NULLS FIRST,
      section_predecessor_section ASC NULLS FIRST,
      page_idx ASC,
      section_idx ASC,
      option_idx ASC;
  `,
    ['id' in params ? params.id : params.name],
  );

  if (!rows.length) {
    throw new NotFoundError(
      'id' in params
        ? `Survey with ID ${params.id} not found`
        : `Survey with name ${params.name} not found`,
    );
  }

  // Get all option groups in its own query if needed
  const optionGroupIds = Array.from(
    new Set(rows.map((row) => row.option_group_id).filter(Boolean)),
  );

  const optionGroups = !optionGroupIds.length
    ? []
    : await getDb().manyOrNone<DBOptionGroup>(
        `SELECT * FROM data.option_group WHERE id = ANY ($1) ORDER BY idx ASC`,
        [optionGroupIds],
      );

  const sectionCategoryGroups = await getSectionCategoryGroups(
    rows.map((row) => row.section_id).filter(Boolean),
  );

  // Get all follow-up section and survey page conditions from the database
  const allConditions = await getSectionConditions(
    rows.map((row) => row.section_id).filter(Boolean),
  );
  return rows.reduce((survey, row) => {
    // Try to find the pre-existing page object
    let page = survey.pages.find((page) => page.id === row.page_id);
    if (!page && (page = dbSurveyJoinToPage(row))) {
      // Page not yet added - add converted row to survey
      survey.pages.push(getPageWithConditions(page, allConditions));
    }

    // Try to find the pre-existing page section object
    let section = page.sections.find(
      (section) => section.id === row.section_id,
    );
    if (!section && (section = dbSurveyJoinToSection(row))) {
      // Section not yet added - add converted row to survey page

      if (
        row.section_parent_section != null ||
        row.section_predecessor_section != null
      ) {
        const column =
          row.section_parent_section != null
            ? 'section_parent_section'
            : 'section_predecessor_section';
        const key =
          row.section_parent_section != null
            ? 'subQuestions'
            : 'followUpSections';

        // Parent section should already exist because of the ordering by parent section rule
        const parentSection =
          page.sections.find((section) => section.id === row[column]) ??
          page.sections
            .find(
              (section) =>
                section.followUpSections?.some(
                  (followUpSection) => followUpSection.id === row[column],
                ) ?? false,
            )
            .followUpSections.find((section) => section.id === row[column]);

        // Initialize subquestion or follow-up section array if it doesn't yet exist

        if (!parentSection[key]) {
          parentSection[key] = [];
        }

        // Try to find the pre-existing subquestion or follow-up section - if none is found, create it from the row
        let linkedSection =
          key === 'subQuestions'
            ? (parentSection as SurveyMapQuestion)[key].find(
                (linkedSection) => linkedSection.id === section.id,
              )
            : parentSection[key].find(
                (linkedSection) => linkedSection.id === section.id,
              );
        if (!linkedSection) {
          if (
            key === 'subQuestions' &&
            (linkedSection = dbSurveyJoinToSection(row) as SurveyMapSubQuestion)
          ) {
            // Subquestion didn't yet exist - add it to the parent section
            parentSection[key].push(linkedSection);
          } else if (
            key === 'followUpSections' &&
            (linkedSection = dbSurveyJoinToSection(
              row,
            ) as SurveyFollowUpSection)
          ) {
            linkedSection = {
              ...linkedSection,
              conditions: dbSectionConditionsToConditions(
                allConditions.filter(
                  (cond) => cond.section_id === linkedSection.id,
                ),
              ),
            } as SurveyFollowUpSection;
            // Follow-up question didn't yet exist - add it to the parent section
            parentSection[key].push(linkedSection as SurveyFollowUpSection);
          }
        }

        if (linkedSection?.type === 'categorized-checkbox') {
          linkedSection.categoryGroups = sectionCategoryGroups
            .filter((group) => group.sectionId === linkedSection.id)
            .map<SectionOptionCategoryGroup>((group) => ({
              id: group.id,
              idx: group.idx,
              name: group.name,
              categories: group.categories,
            }));
        }

        // If question contains options, add the option in the current row there
        if ('options' in linkedSection) {
          const option = dbSurveyJoinToOption(row);
          if (option) {
            linkedSection.options.push(option);
          }
        }
      } else {
        page.sections.push(section);
      }
    }

    if (section?.type === 'categorized-checkbox') {
      section.categoryGroups = sectionCategoryGroups
        .filter((group) => group.sectionId === section.id)
        .map<SectionOptionCategoryGroup>((group) => ({
          id: group.id,
          idx: group.idx,
          name: group.name,
          categories: group.categories,
        }));
    }

    // Only look for options if the section type allows options
    if (sectionTypesWithOptions.includes(section?.type)) {
      // For some reason TS cannot infer the section here correctly from the if above - assume the type in the new variable
      const question = section as SurveyRadioQuestion | SurveyCheckboxQuestion;
      // Try to find the pre-existing question option object
      let option = question.options.find(
        (option) => option.id === row.option_id,
      );
      if (!option && (option = dbSurveyJoinToOption(row))) {
        // Option not yet added - add converted row to section
        question.options.push(option);
      }
    }

    // Gather grouped options only for grouped checkbox questions
    if (section?.type === 'grouped-checkbox') {
      let group = section.groups.find(
        (group) => group?.id === row.option_group_id,
      );

      // If the group wasn't added yet, add it from the different query result
      if (!group) {
        const dbGroup = optionGroups.find(
          (group) => group.id === row.option_group_id,
        );
        // Add option group if it was found (otherwise ignore)
        if (dbGroup) {
          group = {
            id: dbGroup?.id,
            name: dbGroup?.name,
            options: [],
          };
          // Groups may be out of order, so use the index from the other query
          section.groups[dbGroup.idx] = group;
        }
      }

      // Only add options if the group exists - otherwise there are no options saved for this group
      if (group) {
        // Add the single option to the group
        group.options.push(dbSurveyJoinToOption(row));
      }
    }

    return survey;
  }, dbSurveyToSurvey(rows[0])) as Survey;
}

export async function getSurveyTitle(
  params: { id: number } | { name: string },
  lang: 'fi' | 'en' = 'fi',
) {
  const survey = await getDb().oneOrNone<{ title: LocalizedText }>(
    `SELECT
      survey.title
      FROM data.survey survey
      WHERE ${'id' in params ? `survey.id = $1` : `survey.name = $1`}
    `,
    ['id' in params ? params.id : params.name],
  );

  const notFoundTitle = {
    fi: 'Kyselyä ei löytynyt',
    en: 'Survey not found',
  };

  return survey ? survey.title[lang] : notFoundTitle[lang];
}

/**
 * Gets the survey with given ID or name from the database.
 * @param params Query parameter (search by ID or name)
 * @returns Requested survey
 */
export async function getSurvey(params: { id: number } | { name: string }) {
  const rows = await getDb().manyOrNone<DBSurveyJoin>(
    `
    SELECT
      survey_page_section.*,
      option.id as option_id,
      option.text as option_text,
      option.idx as option_idx,
      option.group_id as option_group_id,
      option.info as option_info,
      (
      SELECT array_agg(ca.category_id)
      FROM data.option_category_assignment ca
      LEFT JOIN data.option_category cat ON ca.category_id = cat.id
      WHERE ca.option_id = option.id
      ) as option_categories
    FROM (
      SELECT
        survey_page.*,
        section.id as section_id,
        section.title as section_title,
        section.body as section_body,
        section.type as section_type,
        section.details as section_details,
        section.idx as section_idx,
        section.parent_section as section_parent_section,
        section.info as section_info,
        section.file_name as section_file_name,
        section.file_path as section_file_path,
        section.predecessor_section as section_predecessor_section
      FROM (
        SELECT
          survey.*,
          page.id as page_id,
          page.title as page_title,
          page.idx as page_idx,
          page.sidebar_type as page_sidebar_type,
          page.sidebar_map_layers as page_sidebar_map_layers,
          page.sidebar_image_path as page_sidebar_image_path,
          page.sidebar_image_name as page_sidebar_image_name,
          page.sidebar_image_alt_text as page_sidebar_image_alt_text,
          page.sidebar_image_size as page_sidebar_image_size,
          page.sidebar_image_attributions as page_sidebar_image_attributions,
          public.ST_AsGeoJSON(public.ST_Transform(page.default_map_view, 3067))::json as default_map_view
        FROM
          (
            SELECT
              survey.*,
              theme.id as theme_id,
              theme.name as theme_name,
              theme.data as theme_data
            FROM data.survey survey
            LEFT JOIN application.theme theme ON survey.theme_id = theme.id
          ) survey
          LEFT JOIN data.survey_page page ON survey.id = page.survey_id
        WHERE ${'id' in params ? `survey.id = $1` : `survey.name = $1`}
      ) AS survey_page
      LEFT JOIN data.page_section section ON survey_page.page_id = section.survey_page_id
    ) AS survey_page_section
    LEFT JOIN data.option option ON survey_page_section.section_id = option.section_id
    ORDER BY
      section_parent_section ASC NULLS FIRST,
      section_predecessor_section ASC NULLS FIRST,
      page_idx ASC,
      section_idx ASC,
      option_idx ASC;
  `,
    ['id' in params ? params.id : params.name],
  );

  if (!rows.length) {
    throw new NotFoundError(
      'id' in params
        ? `Survey with ID ${params.id} not found`
        : `Survey with name ${params.name} not found`,
    );
  }

  // Get all option groups in its own query if needed
  const optionGroupIds = Array.from(
    new Set(rows.map((row) => row.option_group_id).filter(Boolean)),
  );

  const optionGroups = !optionGroupIds.length
    ? []
    : await getDb().manyOrNone<DBOptionGroup>(
        `SELECT * FROM data.option_group WHERE id = ANY ($1) ORDER BY idx ASC`,
        [optionGroupIds],
      );

  const sectionCategoryGroups = await getSectionCategoryGroups(
    rows.map((row) => row.section_id).filter(Boolean),
  );

  // Get all follow-up section and survey page conditions from the database
  const allConditions = await getSectionConditions(
    rows.map((row) => row.section_id).filter(Boolean),
  );
  return rows.reduce((survey, row) => {
    // Try to find the pre-existing page object
    let page = survey.pages.find((page) => page.id === row.page_id);
    if (!page && (page = dbSurveyJoinToPage(row))) {
      // Page not yet added - add converted row to survey
      survey.pages.push(getPageWithConditions(page, allConditions));
    }

    // Try to find the pre-existing page section object
    let section = page.sections.find(
      (section) => section.id === row.section_id,
    );
    if (!section && (section = dbSurveyJoinToSection(row))) {
      // Section not yet added - add converted row to survey page

      if (
        row.section_parent_section != null ||
        row.section_predecessor_section != null
      ) {
        const column =
          row.section_parent_section != null
            ? 'section_parent_section'
            : 'section_predecessor_section';
        const key =
          row.section_parent_section != null
            ? 'subQuestions'
            : 'followUpSections';

        // Parent section should already exist because of the ordering by parent section rule
        const parentSection =
          page.sections.find((section) => section.id === row[column]) ??
          page.sections
            .find(
              (section) =>
                section.followUpSections?.some(
                  (followUpSection) => followUpSection.id === row[column],
                ) ?? false,
            )
            .followUpSections.find((section) => section.id === row[column]);

        // Initialize subquestion or follow-up section array if it doesn't yet exist

        if (!parentSection[key]) {
          parentSection[key] = [];
        }

        // Try to find the pre-existing subquestion or follow-up section - if none is found, create it from the row
        let linkedSection =
          key === 'subQuestions'
            ? (parentSection as SurveyMapQuestion)[key].find(
                (linkedSection) => linkedSection.id === section.id,
              )
            : parentSection[key].find(
                (linkedSection) => linkedSection.id === section.id,
              );
        if (!linkedSection) {
          if (
            key === 'subQuestions' &&
            (linkedSection = dbSurveyJoinToSection(row) as SurveyMapSubQuestion)
          ) {
            // Subquestion didn't yet exist - add it to the parent section
            parentSection[key].push(linkedSection);
          } else if (
            key === 'followUpSections' &&
            (linkedSection = dbSurveyJoinToSection(
              row,
            ) as SurveyFollowUpSection)
          ) {
            linkedSection = {
              ...linkedSection,
              conditions: dbSectionConditionsToConditions(
                allConditions.filter(
                  (cond) => cond.section_id === linkedSection.id,
                ),
              ),
            } as SurveyFollowUpSection;
            // Follow-up question didn't yet exist - add it to the parent section
            parentSection[key].push(linkedSection as SurveyFollowUpSection);
          }
        }

        if (linkedSection?.type === 'categorized-checkbox') {
          linkedSection.categoryGroups = sectionCategoryGroups
            .filter((group) => group.sectionId === linkedSection.id)
            .map<SectionOptionCategoryGroup>((group) => ({
              id: group.id,
              idx: group.idx,
              name: group.name,
              categories: group.categories,
            }));
        }

        // If question contains options, add the option in the current row there
        if ('options' in linkedSection) {
          const option = dbSurveyJoinToOption(row);
          if (option) {
            linkedSection.options.push(option);
          }
        }
      } else {
        page.sections.push(section);
      }
    }

    if (section?.type === 'categorized-checkbox') {
      section.categoryGroups = sectionCategoryGroups
        .filter((group) => group.sectionId === section.id)
        .map<SectionOptionCategoryGroup>((group) => ({
          id: group.id,
          idx: group.idx,
          name: group.name,
          categories: group.categories,
        }));
    }

    // Only look for options if the section type allows options
    if (sectionTypesWithOptions.includes(section?.type)) {
      // For some reason TS cannot infer the section here correctly from the if above - assume the type in the new variable
      const question = section as
        | SurveyRadioQuestion
        | SurveyCheckboxQuestion
        | SurveySortingQuestion
        | SurveyCategorizedCheckboxQuestion;
      // Try to find the pre-existing question option object
      let option = question.options.find(
        (option) => option.id === row.option_id,
      );
      if (!option && (option = dbSurveyJoinToOption(row))) {
        // Option not yet added - add converted row to section
        question.options.push(option);
      }
    }

    // Gather grouped options only for grouped checkbox questions
    if (section?.type === 'grouped-checkbox') {
      let group = section.groups.find(
        (group) => group?.id === row.option_group_id,
      );

      // If the group wasn't added yet, add it from the different query result
      if (!group) {
        const dbGroup = optionGroups.find(
          (group) => group.id === row.option_group_id,
        );
        // Add option group if it was found (otherwise ignore)
        if (dbGroup) {
          group = {
            id: dbGroup?.id,
            name: dbGroup?.name,
            options: [],
          };
          // Groups may be out of order, so use the index from the other query
          section.groups[dbGroup.idx] = group;
        }
      }

      // Only add options if the group exists - otherwise there are no options saved for this group
      if (group) {
        // Add the single option to the group
        group.options.push(dbSurveyJoinToOption(row));
      }
    }

    return survey;
  }, dbSurveyToSurvey(rows[0])) as Survey;
}

/**
 * Get all surveys from the db.
 *
 * @param authorId - Optional ID of the author to filter surveys by. If not provided, surveys from all authors are returned.
 * @param filterByPublished - Optional flag to filter only published surveys. If true, only published surveys are included.
 * @param editingUser - Optional user object. If provided, only surveys editable by this user are returned.
 * @returns Array of Surveys
 */
export async function getSurveys(
  authorId?: string,
  filterByPublished?: boolean,
  editingUser?: Express.User,
) {
  const rows = await getDb().manyOrNone<DBSurvey>(
    `SELECT
    COUNT(sub)::int AS submission_count,
    survey.*
  FROM
    data.survey survey
    LEFT JOIN data.submission sub ON sub.survey_id = survey.id AND sub.unfinished_token IS NULL
  WHERE
    ($1 IS NULL OR author_id = $1)
  GROUP BY survey.id
  ORDER BY updated_at DESC`,
    [authorId, filterByPublished],
  );

  const filteredRowsByEditingUser = editingUser
    ? (
        await Promise.all(
          rows.map(async (survey) =>
            (await userCanEditSurvey(editingUser, survey.id, survey))
              ? survey
              : null,
          ),
        )
      ).filter(Boolean)
    : rows;

  return filteredRowsByEditingUser
    .map((row) => dbSurveyToSurvey(row))
    .filter((survey) => (filterByPublished ? isPublished(survey) : survey));
}

/**
 * Creates a new survey entry into the database
 * @param user Author
 */
export async function createSurvey(user: User) {
  const surveyRow = await getDb().one<DBSurvey>(
    `INSERT INTO data.survey (author_id) VALUES ($1) RETURNING *`,
    [user.id],
  );

  if (!surveyRow) {
    throw new InternalServerError(`Error while creating a new survey`);
  }

  const survey = dbSurveyToSurvey(surveyRow);
  const page = await createSurveyPage(survey.id);

  return { ...survey, pages: [page] };
}

/**
 * Upserts (updates or inserts) given survey page section with given index.
 * @param section Section
 * @param index Index
 * @returns Updated DB section
 */
async function upsertSection(
  section: DBSurveyPageSection,
  index: number,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx || getDb();
  // Negative IDs can be assigned as temporary IDs for e.g. drag and drop - change them to null
  return await conn.one<DBSurveyPageSection>(
    `
    INSERT INTO data.page_section (id, survey_page_id, idx, title, type, body, details, parent_section, info, file_name, file_path, predecessor_section)
    VALUES (
      COALESCE(
        CASE
          WHEN $(id) < 0 THEN NULL
          ELSE $(id)::integer
        END,
        NEXTVAL('data.page_section_id_seq')
      ),
      $(surveyPageId),
      $(index),
      $(title)::json,
      $(type),
      $(body)::json,
      $(details)::json,
      $(parentSection),
      $(info),
      $(fileName),
      $(filePath),
      $(predecessorSection)
    )
    ON CONFLICT (id) DO
      UPDATE SET
        survey_page_id = $(surveyPageId),
        idx = $(index),
        title = $(title)::json,
        body = $(body)::json,
        details = $(details)::json,
        parent_section = $(parentSection),
        info = $(info),
        file_name = $(fileName),
        file_path = $(filePath),
        predecessor_section = $(predecessorSection)
    RETURNING *
  `,
    {
      id: section.id,
      surveyPageId: section.survey_page_id,
      index,
      title: section.title,
      type: section.type,
      body: section.body,
      details: section.details,
      parentSection: section.parent_section,
      info: section.info,
      fileName: section.file_name,
      filePath: section.file_path,
      predecessorSection: section.predecessor_section,
    },
  );
}

/**
 * Upserts (updates or inserts) given question option with given index.
 * @param option Option
 * @param index Index
 * @returns Updated DB option
 */
async function upsertOption(
  option: DBSectionOption,
  index: number,
  tx: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Negative IDs can be assigned as temporary IDs for e.g. drag and drop - change them to null
  return await conn.one<DBSectionOption>(
    `
    INSERT INTO data.option (id, text, section_id, idx, group_id, info)
    VALUES (
      COALESCE(
        CASE
          WHEN $(id) < 0 THEN NULL
          ELSE $(id)::integer
        END,
        NEXTVAL('data.option_id_seq')
      ),
      $(text)::json,
      $(sectionId),
      $(index),
      $(groupId),
      $(info)::json
    )
    ON CONFLICT (id) DO
      UPDATE SET
        text = $(text)::json,
        section_id = $(sectionId),
        idx = $(index),
        group_id = $(groupId),
        info = $(info)::json
    RETURNING *
  `,
    {
      id: option.id,
      text: option.text,
      sectionId: option.section_id,
      index,
      groupId: option.group_id,
      info: option.info,
    },
  );
}

/**
 * Upserts (updates or inserts) given option category assignments.
 * @param group Option category group
 * @param index Index
 * @returns Updated DB option category group
 */
async function insertOptionCategoryAssignment(
  assignment: DBSectionOptionCategoryAssignment,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  return await conn.one<DBSectionOptionCategoryAssignment>(
    `
    INSERT INTO data.option_category_assignment (option_id, category_id)
    VALUES ($(optionId), $(categoryId))
    RETURNING option_id, category_id
    `,
    {
      optionId: assignment.option_id,
      categoryId: assignment.category_id,
    },
  );
}

/**
 * Inserts a new option category into the database.
 * @param Option category
 * @returns Inserted DB option category
 */
async function insertOptionCategory(
  category: Omit<DBSectionOptionCategory, 'id'>,
  groupId: string,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  return await conn.one<DBSectionOptionCategory>(
    `
    INSERT INTO data.option_category (name, category_group_id)
    VALUES (
      $(name)::json,
      $(groupId)
    )
    RETURNING id, name, category_group_id
  `,
    {
      name: category.name,
      groupId,
    },
  );
}

/**
 * Upserts (updates or inserts) given option group with given index.
 * @param group Option group
 * @param index Index
 * @returns Updated DB option group
 */
async function upsertOptionGroup(
  group: DBOptionGroup,
  index: number,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Negative IDs can be assigned as temporary IDs for e.g. drag and drop - change them to null
  return await conn.one<DBOptionGroup>(
    `
    INSERT INTO data.option_group (id, name, idx, section_id)
    VALUES (
      COALESCE(
        CASE
          WHEN $(id) < 0 THEN NULL
          ELSE $(id)::integer
        END,
        NEXTVAL('data.option_group_id_seq')
      ),
      $(name)::json,
      $(index),
      $(sectionId)
    )
    ON CONFLICT (id) DO
      UPDATE SET
        name = $(name)::json,
        idx = $(index),
        section_id = $(sectionId)
    RETURNING *
  `,
    {
      id: group.id,
      name: group.name,
      sectionId: group.section_id,
      index,
    },
  );
}

/**
 * Inserts new conditions and updates existing conditions in the database
 * @param sectionId
 * @param conditions
 */
async function upsertSectionConditions(
  sectionId: number,
  pageId: number,
  conditions: Conditions,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  const conditionRows = conditionsToRows(conditions, sectionId, pageId);

  if (conditionRows.length === 0) return;

  const upsertQuery =
    getMultiInsertQuery(conditionRows, conditionColumnSet) +
    ` ON CONFLICT (id) DO UPDATE SET
        equals = excluded.equals,
        less_than = excluded.less_than,
        greater_than = excluded.greater_than
      RETURNING *`;

  const rows = await conn.manyOrNone(upsertQuery);

  if (Object.values(conditions).some((values) => values?.length > 0) && !rows)
    throw new Error('Unable to upsert conditions');
  return rows;
}

/**
 *
 * @param conditions
 * @returns
 */
async function deleteSectionConditions(
  pageIds: number[],
  sectionIds: number[],
  tx?: pgPromise.ITask<{}>,
) {
  let rows: { id: number }[];

  const conn = tx ?? getDb();

  if (pageIds && pageIds.length > 0) {
    rows = await conn.manyOrNone<{ id: number }>(
      'DELETE FROM data.section_conditions WHERE survey_page_id = ANY ($1) RETURNING id',
      [pageIds],
    );
  } else {
    rows = await conn.manyOrNone<{ id: number }>(
      'DELETE FROM data.section_conditions WHERE section_id = ANY ($1) RETURNING id',
      [sectionIds],
    );
  }

  if (!rows) throw new Error('Error deleting conditions');
  return rows;
}

async function getSectionConditions(sectionIds: number[]) {
  return await getDb().manyOrNone<DBAllConditions>(
    'SELECT id, section_id, survey_page_id, equals, less_than, greater_than FROM data.section_conditions WHERE section_id = ANY ($1)',
    [sectionIds],
  );
}

async function getSectionCategoryGroups(sectionIds: number[]) {
  const result = await getDb().manyOrNone<
    DBSectionOptionCategoryGroup & {
      category_id: string;
      category_name: LocalizedText;
    }
  >(
    `
    SELECT
        cg.id,
        cg.idx,
        cg.name,
        cg.section_id,
        c.id AS category_id,
        c.name AS category_name
    FROM data.option_category_group cg
    LEFT JOIN data.option_category c ON c.category_group_id = cg.id
    WHERE section_id = ANY ($1)
    ORDER BY cg.section_id, cg.idx ASC`,
    [sectionIds],
  );
  return result.reduce<(SectionOptionCategoryGroup & { sectionId: number })[]>(
    (groups, row) => {
      // Try to find the pre-existing group
      let group = groups.find((g) => g.id === row.id);
      if (!group) {
        // Group not yet added - add converted row to survey
        group = {
          id: row.id,
          name: row.name,
          idx: row.idx,
          sectionId: row.section_id,
          categories: [],
        };
        groups.push(group);
      }

      // Add the category to the group
      if (row.category_id) {
        group.categories.push({
          id: row.category_id,
          name: row.category_name,
        });
      }

      return groups;
    },
    [],
  );
}

/**
 * When updating a survey, deletes all sections (and subsections linked to them) that should be removed from DB.
 * @param surveyId Survey ID
 * @param newSections New sections
 */
async function deleteRemovedSections(
  surveyId: number,
  newSections: DBSurveyPageSection[],
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Get all existing sections
  const rows = await conn.manyOrNone<{ id: number }>(
    `SELECT id FROM data.page_section WHERE parent_section IS NULL AND predecessor_section IS NULL AND survey_page_id IN (
       SELECT id FROM data.survey_page WHERE survey_id = $1
    )`,
    [surveyId],
  );
  const existingSectionIds = rows.map((row) => row.id);

  // All existing sections that aren't included in new sections should be removed
  const removedSectionIds = existingSectionIds.filter((id) =>
    (newSections ?? []).every((newSection) => newSection.id !== id),
  );
  if (removedSectionIds.length) {
    await conn.none(
      `DELETE FROM data.page_section WHERE id = ANY ($1) OR parent_section = ANY ($1) OR predecessor_section = ANY($1)`,
      [removedSectionIds],
    );
  }
}

/**
 * When updating a section, deletes all follow-up sections or subquestions that should be removed from DB.
 * @param parentSectionId Parent section ID
 * @param newFollowUpSections New follow-up sections
 */
async function deleteRemovedLinkedSections(
  parentSectionId: number,
  newSubQuestions: SurveyMapSubQuestion[],
  newFollowUpSections: SurveyPageSection[],
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Get all existing linked sections (follow-up sections can have child sections but child sections can't have follow-up sections)
  const rows = await conn.manyOrNone<{ id: number }>(
    `
    WITH follow_ups AS (
      SELECT id
      FROM data.page_section
      WHERE predecessor_section = $1
    ),
    follow_up_child_sections AS (
      SELECT ps.id
      FROM data.page_section ps
      INNER JOIN follow_ups ON ps.parent_section = follow_ups.id
    )
    SELECT id FROM follow_ups
    UNION
    SELECT id FROM follow_up_child_sections
    UNION
    SELECT id FROM data.page_section WHERE parent_section = $1;
    `,
    [parentSectionId],
  );

  const existingQuestionIds = rows.map((row) => row.id);

  const newSections = [
    ...(newSubQuestions ?? []),
    ...(newFollowUpSections ?? []),
  ];

  // All existing sections that aren't included in new sections should be removed
  const removedQuestionIds = existingQuestionIds.filter((id) =>
    (newSections ?? []).every((newQuestion) => newQuestion.id !== id),
  );
  if (removedQuestionIds.length) {
    await conn.none(`DELETE FROM data.page_section WHERE id = ANY ($1)`, [
      removedQuestionIds,
    ]);
  }
}

/**
 * When updating a page section, deletes all options and option categories that should be removed from DB.
 * @param sectionId Section ID
 * @param newOptions New options
 * @param optionGroupId Option group ID
 */
async function deleteRemovedOptions(
  sectionId: number,
  newOptions: SectionOption[],
  optionGroupId?: number,
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Get all existing options
  const rows =
    optionGroupId != null
      ? await conn.manyOrNone<{ id: number }>(
          `SELECT id FROM data.option WHERE section_id = $1 AND group_id = $2`,
          [sectionId, optionGroupId],
        )
      : await conn.manyOrNone<{ id: number }>(
          `SELECT id FROM data.option WHERE section_id = $1 AND group_id IS NULL`,
          [sectionId],
        );
  const existingOptionIds = rows.map((row) => row.id);

  // All existing options that aren't included in new options should be removed
  const removedOptionIds = existingOptionIds.filter((id) =>
    (newOptions ?? []).every((newOption) => newOption.id !== id),
  );
  if (removedOptionIds.length) {
    await conn.none(`DELETE FROM data.option WHERE id = ANY ($1)`, [
      removedOptionIds,
    ]);
  }
}

/**
 * When updating a page section, deletes all option groups that should be removed from DB.
 * @param sectionId Section ID
 * @param newGroups New option groups
 * @param optionGroupId Option group ID
 */
async function deleteRemovedOptionGroups(
  sectionId: number,
  newGroups: SectionOptionGroup[],
  tx?: pgPromise.ITask<{}>,
) {
  const conn = tx ?? getDb();
  // Get all existing option groups
  const rows = await conn.manyOrNone<{ id: number }>(
    `SELECT id FROM data.option_group WHERE section_id = $1`,
    [sectionId],
  );
  const existingGroupIds = rows.map((row) => row.id);

  // All existing groups that aren't included in new groups should be removed
  const removedGroupIds = existingGroupIds.filter((id) =>
    (newGroups ?? []).every((newGroup) => newGroup.id !== id),
  );
  if (removedGroupIds.length) {
    await conn.none(`DELETE FROM data.option_group WHERE id = ANY ($1)`, [
      removedGroupIds,
    ]);
  }
}

async function updateCategoryGroups(
  sectionId: SurveySectionRow['id'],
  categoryGroups: SectionOptionCategoryGroup[],
  tx?: pgPromise.ITask<{}>,
): Promise<(DBSectionOptionCategoryGroup & { draftId: string })[]> {
  const conn = tx ?? getDb();
  // Delete existing option category groups and related categories for this section.
  await conn.none(
    `DELETE FROM data.option_category_group WHERE section_id = $1`,
    [sectionId],
  );

  const categoryGroupRows = categoryGroups.map((group) => ({
    name: group.name,
    idx: group.idx,
    section_id: sectionId,
    draftId: group.id, // Assign client generated ID to draftId for later reference
  }));

  return Promise.all(
    categoryGroupRows.map(async (group) => {
      const { id } = await conn.one<{ id: string }>(
        `INSERT INTO data.option_category_group (name, idx, section_id)
        VALUES ($1, $2, $3)
       RETURNING id`,
        [group.name, group.idx, group.section_id],
      );
      return { ...group, id };
    }),
  );
}

async function upsertCategories(
  categoryGroups: SectionOptionCategoryGroup[],
  tx: pgPromise.ITask<{}>,
): Promise<(DBSectionOptionCategory & { draftId: string })[]> {
  // Flatten categories from all groups.
  const categoriesData = categoryGroups.flatMap((group) =>
    group.categories.map((category) => ({
      name: category.name,
      category_group_id: group.id,
      draftId: category.id,
    })),
  );

  if (categoriesData.length === 0) return [];

  return Promise.all(
    categoriesData.map(async (category) => {
      const { id } = await insertOptionCategory(
        category,
        category.category_group_id,
        tx,
      );
      return {
        ...category,
        id,
      };
    }),
  );
}

async function upsertCategoryAssignments(
  options: SectionOption[],
  categories: (DBSectionOptionCategory & { draftId: string })[],
  tx: pgPromise.ITask<{}>,
): Promise<DBSectionOptionCategoryAssignment[]> {
  const categoryAssignments = options
    .flatMap((option) => {
      return (
        option.categories?.map((catId) => {
          const categoryId = categories.find(
            (cat) => cat.draftId === catId,
          )?.id;
          if (!categoryId) return null;

          return {
            option_id: option.id,
            category_id: categoryId,
          };
        }) ?? []
      );
    })
    .filter(Boolean);

  if (categoryAssignments.length === 0) return [];

  return Promise.all(
    categoryAssignments.map((assignment) =>
      insertOptionCategoryAssignment(assignment, tx),
    ),
  );
}

/**
 * Updates section option categories and category groups for a given section.
 * @returns All saved category rows in the provided category groups.
 */
async function updateSectionOptionCategories(
  sectionId: SurveySectionRow['id'],
  categoryGroups: SectionOptionCategoryGroup[],
  t: pgPromise.ITask<{}>,
) {
  if (!categoryGroups) {
    return null;
  }

  const categoryGroupRows = await updateCategoryGroups(
    sectionId,
    categoryGroups,
    t,
  );

  const savedCategoryGroups = categoryGroups.map((group) => ({
    ...group,
    id: categoryGroupRows.find(
      (categoryGroupRow) => categoryGroupRow.draftId === group.id,
    )?.id,
  }));

  return upsertCategories(savedCategoryGroups, t);
}

type SurveySectionRow = ReturnType<typeof surveySectionsToRows>[number];

async function updateSurveySections(survey: Survey, t: pgPromise.ITask<{}>) {
  // Form a flat array of all new section rows under each page
  const sections = survey.pages.reduce((result, page) => {
    return [...result, ...surveySectionsToRows(page.sections, page.id)];
  }, [] as SurveySectionRow[]);

  if (!areSectionCountLimitsRespected(sections)) {
    throw new BadRequestError('Section count limits not respected.');
  }
  // Delete sections that were removed from the updated survey
  await deleteRemovedSections(survey.id, sections, t);

  await Promise.all(
    sections.map(async (section) => {
      const sectionRow = await upsertSection(section, section.idx, t);

      // Delete options that were removed
      await deleteRemovedOptions(section.id, section.options, undefined, t);

      let categoryRows:
        | Awaited<ReturnType<typeof updateSectionOptionCategories>>
        | undefined;
      if (section.categoryGroups) {
        categoryRows = await updateSectionOptionCategories(
          sectionRow.id,
          section.categoryGroups,
          t,
        );
      }

      // Update/insert the remaining options
      if (section.options?.length) {
        const options = optionsToRows(section.options, sectionRow.id);

        const optionRows = await Promise.all(
          options.map((option, index) => upsertOption(option, index, t)),
        );

        if (categoryRows) {
          const optionsWithCategories = section.options.map<SectionOption>(
            (option, index) => ({
              ...option,
              id: optionRows.find((optionRow) => optionRow.idx === index)?.id,
            }),
          );

          await upsertCategoryAssignments(
            optionsWithCategories,
            categoryRows,
            t,
          );
        }
      }

      // Delete removed subquestion and follow-up sections
      await deleteRemovedLinkedSections(
        section.id,
        section.subQuestions,
        section.followUpSections,
        t,
      );

      // If there are subquestions or follow-up sections, update them
      if (section.subQuestions?.length || section.followUpSections?.length) {
        const linkedSections = [
          ...surveySectionsToRows(
            section?.subQuestions ?? [],
            section.survey_page_id,
            sectionRow.id,
          ),
          ...surveySectionsToRows(
            section?.followUpSections ?? [],
            section.survey_page_id,
            null,
            sectionRow.id,
          ),
        ];

        // Update each subquestion and follow-up section in its own block
        await Promise.all(
          linkedSections.map(async (linkedSection, index) => {
            const linkedSectionRow = await upsertSection(
              linkedSection,
              index,
              t,
            );

            // Refresh conditions for a follow-up section
            if (linkedSection.predecessor_section) {
              // Upsert follow-up section subquestions if applicable

              if (linkedSection?.subQuestions) {
                const subQuestionRows = surveySectionsToRows(
                  linkedSection.subQuestions,
                  linkedSection.survey_page_id,
                  linkedSectionRow.id,
                );

                await Promise.all(
                  subQuestionRows.map(async (question, index) => {
                    const sectionRow = await upsertSection(question, index, t);

                    // Delete options that were removed
                    await deleteRemovedOptions(
                      question.id,
                      question.options,
                      undefined,
                      t,
                    );

                    // Update/insert the remaining options
                    if (question.options?.length) {
                      const options = optionsToRows(
                        question.options,
                        sectionRow.id,
                      );
                      await Promise.all(
                        options.map((option, index) =>
                          upsertOption(option, index, t),
                        ),
                      );
                    }
                  }),
                );
              }

              // use sectionRow id that was generated when saving follow-up section to db
              await deleteSectionConditions(null, [linkedSectionRow.id], t);
              // Filter out null values from conditions caused by trying to save "-" as numeric condition
              const validConditions = {
                equals: linkedSection.conditions.equals.filter(
                  (value) => value != null,
                ),
                lessThan: linkedSection.conditions.lessThan.filter(
                  (value) => value != null,
                ),
                greaterThan: linkedSection.conditions.greaterThan.filter(
                  (value) => value != null,
                ),
              };

              await upsertSectionConditions(
                linkedSectionRow.id,
                null,
                validConditions,
                t,
              );
            }

            // Delete options that were removed
            await deleteRemovedOptions(
              linkedSection.id,
              linkedSection.options,
              undefined,
              t,
            );

            let categoryRows:
              | Awaited<ReturnType<typeof updateSectionOptionCategories>>
              | undefined;
            if (linkedSection.categoryGroups) {
              categoryRows = await updateSectionOptionCategories(
                linkedSectionRow.id,
                linkedSection.categoryGroups,
                t,
              );
            }

            // Update/insert the remaining options
            if (linkedSection.options?.length) {
              const optionRows = optionsToRows(
                linkedSection.options,
                linkedSectionRow.id,
              );
              const linkedSectionDbOptions = await Promise.all(
                optionRows.map((option, index) =>
                  upsertOption(option, index, t),
                ),
              );

              if (categoryRows) {
                const optionsWithCategories =
                  linkedSection.options.map<SectionOption>((option, index) => ({
                    ...option,
                    id: linkedSectionDbOptions.find(
                      (optionRow) => optionRow.idx === index,
                    )?.id,
                  }));

                await upsertCategoryAssignments(
                  optionsWithCategories,
                  categoryRows,
                  t,
                );
              }
            }

            await deleteRemovedOptionGroups(
              linkedSectionRow.id,
              linkedSection.groups,
              t,
            );
            await updateSectionOptionGroups(linkedSection, linkedSectionRow, t);
          }),
        );
      }

      await deleteRemovedOptionGroups(section.id, section.groups, t);
      await updateSectionOptionGroups(section, sectionRow, t);
    }),
  );
}

async function updateSectionOptionGroups(
  section: SurveySectionRow,
  sectionRow: DBSurveyPageSection,
  t: pgPromise.ITask<{}>,
) {
  // If there are option groups, update them
  if (section.groups?.length) {
    await Promise.all(
      section.groups.map(async (group, index) => {
        const groupRow = await upsertOptionGroup(
          {
            id: group.id,
            name: group.name,
            section_id: sectionRow.id,
            idx: index,
          },
          index,
          t,
        );

        // Delete removed options from the group
        await deleteRemovedOptions(section.id, group.options, groupRow.id, t);

        // Upsert all options
        const options = optionsToRows(
          group.options,
          sectionRow.id,
          groupRow.id,
        );
        await Promise.all(
          options.map((option, index) => upsertOption(option, index, t)),
        );
      }),
    );
  }
}

async function updateSurveyConditions(survey: Survey, t: pgPromise.ITask<{}>) {
  await Promise.all(
    survey.pages.map(async (page) => {
      const sectionIds = Object.keys(page.conditions).map((sectionId) => {
        return Number(sectionId);
      });

      await deleteSectionConditions([page.id], sectionIds, t);
      await Promise.all(
        Object.entries(page.conditions).map(async ([sectionId, conditions]) => {
          // Filter out null values from conditions caused by trying to save "-" as numeric condition
          const validConditions = {
            equals: conditions.equals.filter((value) => value != null),
            lessThan: conditions.lessThan.filter((value) => value != null),
            greaterThan: conditions.greaterThan.filter(
              (value) => value != null,
            ),
          };
          await upsertSectionConditions(
            Number(sectionId),
            page.id,
            validConditions,
            t,
          );
        }),
      );
    }),
  );
}

/**
 * Updates a premade survey entry
 * @param survey
 */
export async function updateSurvey(survey: Survey) {
  // Wrap all of the upserting goodness inside a single transaction
  await getDb().tx(async (t) => {
    await validateSurveyContentIds(survey, t);

    // Update the survey itself
    const surveyRow = await t
      .one<DBSurvey>(
        `UPDATE data.survey SET
        name = $2,
        title = $3,
        subtitle = $4,
        author = $5,
        author_unit = $6,
        map_url = $7,
        start_date = $8,
        end_date = $9,
        allow_test_survey = $10,
        thanks_page_title = $11,
        thanks_page_text = $12,
        background_image_name = $13,
        background_image_path = $14,
        thanks_page_image_name = $15,
        thanks_page_image_path = $16,
        admins = $17,
        theme_id = $18,
        section_title_color = $19,
        email_enabled = $20,
        email_auto_send_to = $21,
        email_subject = $22,
        email_body = $23,
        email_info = $24::json,
        allow_saving_unfinished = $25,
        localisation_enabled = $26,
        display_privacy_statement = $27,
        email_registration_required = $28,
        email_include_personal_info = $29,
        thanks_image_display_attributions = $30,
        background_image_display_attributions = $31
      WHERE id = $1 RETURNING *`,
        [
          survey.id,
          survey.name,
          survey.title,
          survey.subtitle,
          survey.author,
          survey.authorUnit,
          survey.mapUrl,
          survey.startDate,
          survey.endDate,
          survey.allowTestSurvey,
          survey.thanksPage.title,
          survey.thanksPage.text,
          survey.backgroundImageName ?? null,
          survey.backgroundImagePath ?? null,
          survey.thanksPage.imageName ?? null,
          survey.thanksPage.imagePath ?? null,
          survey.admins,
          survey.theme?.id ?? null,
          survey.sectionTitleColor,
          survey.email.enabled,
          survey.email.autoSendTo,
          survey.email.subject,
          survey.email.body,
          JSON.stringify(survey.email.info),
          survey.allowSavingUnfinished,
          survey.localisationEnabled,
          survey.displayPrivacyStatement,
          survey.emailRegistrationRequired,
          survey.email.includePersonalInfo,
          survey.displayThanksAttributions,
          survey.displayBackgroundAttributions,
        ],
      )
      .catch((error) => {
        throw error.constraint === 'survey_name_key'
          ? new BadRequestError(
              `Survey name ${survey.name} already exists`,
              'duplicate_survey_name',
            )
          : error;
      });

    if (!surveyRow) {
      throw new NotFoundError(`Survey with ID ${survey.id} not found`);
    }

    // Update the survey pages
    await t.none(
      getMultiUpdateQuery(
        surveyPagesToRows(survey.pages, survey.id),
        surveyPageColumnSet,
      ) + ' WHERE t.id = v.id AND t.survey_id = v.survey_id',
    );

    await updateSurveyConditions(survey, t);
    await updateSurveySections(survey, t);
  });
  return await getSurvey({ id: survey.id });
}

/**
 * Delete a survey
 * @param survey
 */
export async function deleteSurvey(id: Number) {
  const row = await getDb().tx(async (t) => {
    const submissions = await t.manyOrNone(
      `SELECT id FROM data.submission WHERE survey_id = $1`,
      [id],
    );

    if (submissions.length > 0) {
      const submissionIds = submissions.map((s) => s.id);
      await t.any(
        `DELETE FROM data.answer_entry WHERE submission_id = ANY ($1);
          DELETE FROM data.personal_info WHERE submission_id = ANY ($1);`,
        [submissionIds],
      );
    }

    return t.oneOrNone<DBSurvey>(
      `DELETE FROM data.survey WHERE id = $1 RETURNING *`,
      [id],
    );
  });

  if (!row) {
    throw new NotFoundError(`Survey with ID ${id} not found`);
  }
}

/**
 * Calculates publish status from survey start and end dates.
 * Survey is considered published when:
 * 1) `startDate` is defined and in the past, and
 * 2) `endDate` is not defined or in the future
 * @param survey Survey
 * @returns Is survey published?
 */
function isPublished(survey: Pick<Survey, 'startDate' | 'endDate'>) {
  const now = new Date();
  return Boolean(
    survey.startDate &&
      now > survey.startDate &&
      (!survey.endDate || now < survey.endDate),
  );
}

/**
 * Function to map survey's db type into the application type
 * @param dbSurvey
 * @returns Survey containing the database entries
 */
function dbSurveyToSurvey(
  dbSurvey: DBSurvey | DBSurveyJoin,
): Omit<Survey, 'createdAt' | 'updatedAt'> {
  const survey = {
    id: dbSurvey.id,
    name: dbSurvey.name,
    title: dbSurvey.title,
    subtitle: dbSurvey.subtitle,
    author: dbSurvey.author,
    authorUnit: dbSurvey.author_unit,
    authorId: dbSurvey.author_id,
    admins: dbSurvey.admins,
    mapUrl: dbSurvey.map_url,
    startDate: dbSurvey.start_date,
    endDate: dbSurvey.end_date,
    allowTestSurvey: dbSurvey.allow_test_survey,
    displayPrivacyStatement: dbSurvey.display_privacy_statement,
    thanksPage: {
      title: dbSurvey.thanks_page_title,
      text: dbSurvey.thanks_page_text,
      imageName: dbSurvey.thanks_page_image_name,
      imagePath: dbSurvey.thanks_page_image_path,
    },
    backgroundImageName: dbSurvey.background_image_name,
    backgroundImagePath: dbSurvey.background_image_path,
    sectionTitleColor: dbSurvey.section_title_color,
    email: {
      enabled: dbSurvey.email_enabled,
      autoSendTo: dbSurvey.email_auto_send_to,
      subject: dbSurvey.email_subject,
      body: dbSurvey.email_body,
      info: dbSurvey.email_info,
      includePersonalInfo: dbSurvey.email_include_personal_info,
    },
    allowSavingUnfinished: dbSurvey.allow_saving_unfinished,
    localisationEnabled: dbSurvey.localisation_enabled,
    emailRegistrationRequired: dbSurvey.email_registration_required,
    displayBackgroundAttributions:
      dbSurvey.background_image_display_attributions,
    displayThanksAttributions: dbSurvey.thanks_image_display_attributions,
    // Single survey row won't contain pages - they get aggregated from a join query
    pages: [],
  };
  return {
    ...survey,
    submissionCount: dbSurvey.submission_count,
    isPublished: isPublished(survey),
    ...('theme_id' in dbSurvey && {
      theme: dbSurveyJoinToTheme(dbSurvey),
    }),
  };
}

/**
 * Converts a DB survey join query row into a survey theme.
 */
function dbSurveyJoinToTheme(dbSurveyJoin: DBSurveyJoin): SurveyTheme {
  return dbSurveyJoin.theme_id == null
    ? null
    : {
        id: dbSurveyJoin.theme_id,
        name: dbSurveyJoin.theme_name,
        data: dbSurveyJoin.theme_data,
      };
}

/**
 * Converts a DB survey join query row into a survey page.
 * @param dbSurveyJoin Join query row
 * @returns Survey page
 */
function dbSurveyJoinToPage(dbSurveyJoin: DBSurveyJoin): SurveyPage {
  return dbSurveyJoin.page_id == null
    ? null
    : {
        id: dbSurveyJoin.page_id,
        title: dbSurveyJoin.page_title,
        sections: [],
        sidebar: {
          type: dbSurveyJoin.page_sidebar_type,
          mapLayers: dbSurveyJoin.page_sidebar_map_layers ?? [],
          imagePath: dbSurveyJoin.page_sidebar_image_path,
          imageName: dbSurveyJoin.page_sidebar_image_name,
          imageAltText: dbSurveyJoin.page_sidebar_image_alt_text,
          imageAttributions: dbSurveyJoin.page_sidebar_image_attributions,
          imageSize: dbSurveyJoin.page_sidebar_image_size,
          defaultMapView: dbSurveyJoin.default_map_view
            ? geometryToGeoJSONFeatureCollection(
                dbSurveyJoin.default_map_view,
                {},
              )
            : null,
        },
        conditions: {},
      };
}

/**
 * Converts a DB survey join query row into a survey page section.
 * @param dbSurveyJoin Join query row
 * @returns Survey page section
 */
function dbSurveyJoinToSection(dbSurveyJoin: DBSurveyJoin): SurveyPageSection {
  const type = dbSurveyJoin.section_type as SurveyPageSection['type'];
  return dbSurveyJoin.section_id == null
    ? null
    : {
        id: dbSurveyJoin.section_id,
        title: dbSurveyJoin.section_title,
        type: dbSurveyJoin.section_type as SurveyPageSection['type'],
        body: dbSurveyJoin.section_body,
        info: dbSurveyJoin.section_info,
        fileName: dbSurveyJoin.section_file_name,
        filePath: dbSurveyJoin.section_file_path,
        // Trust that the JSON in the DB fits the rest of the detail fields
        ...(dbSurveyJoin.section_details as any),
        // Add an initial empty option array if the type allows options
        ...(sectionTypesWithOptions.includes(type) && { options: [] }),
        // Add an initial empty group array if the type allows option groups
        ...(type === 'grouped-checkbox' && { groups: [] }),
        // Add an initial empty subquestions array if the type allows subquestions
        ...(type === 'map' && { subQuestions: [] }),
        // Add an initial empty category groups array if the type allows categorized options
        ...(type === 'categorized-checkbox' && { categoryGroups: [] }),
      };
}

/**
 * Converts a DB survey join query row into a question option.
 * @param dbSurveyJoin Join query row
 * @returns Question option
 */
function dbSurveyJoinToOption(dbSurveyJoin: DBSurveyJoin): SectionOption {
  return dbSurveyJoin.option_id == null
    ? null
    : {
        id: dbSurveyJoin.option_id,
        text: dbSurveyJoin.option_text,
        info: dbSurveyJoin.option_info,
        ...(dbSurveyJoin.option_categories && {
          categories: dbSurveyJoin.option_categories,
        }),
      };
}

/**
 * Converts a DB condition query row(s) for a single section into section conditions
 * @param dbSectionConditions
 * @returns
 */

function dbSectionConditionsToConditions(
  dbSectionConditions: DBSectionCondition[],
): Conditions {
  return dbSectionConditions.reduce(
    (conditions, condition) => {
      if (condition.equals != null) {
        return {
          ...conditions,
          equals: [...conditions.equals, condition.equals],
        };
      } else if (condition.less_than != null) {
        return {
          ...conditions,
          lessThan: [...conditions.lessThan, condition.less_than],
        };
      } else if (condition.greater_than != null) {
        return {
          ...conditions,
          greaterThan: [...conditions.greaterThan, condition.greater_than],
        };
      }
    },
    {
      equals: [],
      lessThan: [],
      greaterThan: [],
    },
  );
}

/**
 * Appends conditions to a survey page
 * @param page
 * @param dbSectionConditions
 */

function getPageWithConditions(
  page: SurveyPage,
  dbSectionConditions: DBSectionCondition[],
) {
  const pageConditions = dbSectionConditions
    .filter((row) => row.survey_page_id === page.id)
    .reduce((pageConditions, conditionRow) => {
      const newConditions = dbSectionConditionsToConditions([conditionRow]);

      if (!pageConditions[conditionRow.section_id]) {
        pageConditions[conditionRow.section_id] = newConditions;
      } else {
        const oldSectionConditions = pageConditions[conditionRow.section_id];

        pageConditions[conditionRow.section_id] = {
          equals: [...oldSectionConditions.equals, ...newConditions.equals],
          lessThan: [
            ...oldSectionConditions.lessThan,
            ...newConditions.lessThan,
          ],
          greaterThan: [
            ...oldSectionConditions.greaterThan,
            ...newConditions.greaterThan,
          ],
        };
      }

      return pageConditions;
    }, {} as SurveyPageConditions);

  return { ...page, conditions: pageConditions };
}

/**
 * Create a new survey page (database row)
 * @returns SurveyPage
 */
export async function createSurveyPage(
  surveyId: number,
  partialPage?: Partial<SurveyPage>,
) {
  const row = await getDb().one<DBSurveyPage>(
    `INSERT INTO data.survey_page (survey_id, idx, title, sidebar_map_layers)
     SELECT
       $1 as survey_id,
       COALESCE(MAX(idx) + 1, 0) as idx,
       '{"fi": ""}'::json,
       $2::json
     FROM data.survey_page WHERE survey_id = $1
     RETURNING *;`,
    [surveyId, JSON.stringify(partialPage?.sidebar?.mapLayers ?? [])],
  );

  if (!row) {
    throw new InternalServerError(`Error while creating a new survey page`);
  }

  return {
    id: row.id,
    title: row.title,
    sections: [],
    sidebar: {
      type: row.sidebar_type,
      mapLayers: partialPage?.sidebar?.mapLayers ?? [],
      imagePath: [],
      imageName: null,
      defaultMapView: null,
    },
    conditions: {},
  } as SurveyPage;
}

/**
 * Delete a survey page with given id
 * @param id
 * @returns SurveyPage
 */
export async function deleteSurveyPage(id: number) {
  const row = await getDb().one<SurveyPage>(
    `DELETE FROM data.survey_page WHERE id = $1 RETURNING *`,
    [id],
  );

  if (!row) {
    throw new InternalServerError(
      `Error while deleting survey page with id: ${id}`,
    );
  }

  return row;
}

/**
 * Function for converting an array of survey pages into an array of survey page db rows
 * @param surveyPages
 * @param surveyId
 * @returns DBSurveyPage[]
 */
function surveyPagesToRows(
  surveyPages: SurveyPage[],
  surveyId: number,
): DBSurveyPage[] {
  return surveyPages.map((surveyPage, index): DBSurveyPage => {
    return {
      id: surveyPage.id,
      idx: index,
      survey_id: surveyId,
      title: surveyPage.title,
      sidebar_type: surveyPage.sidebar.type,
      sidebar_map_layers: JSON.stringify(surveyPage.sidebar.mapLayers),
      sidebar_image_path: surveyPage.sidebar.imagePath,
      sidebar_image_name: surveyPage.sidebar.imageName,
      sidebar_image_alt_text: surveyPage.sidebar.imageAltText,
      sidebar_image_size: surveyPage.sidebar.imageSize,
      sidebar_image_attributions: surveyPage.sidebar.imageAttributions,
      default_map_view:
        surveyPage.sidebar.defaultMapView?.features[0]?.geometry ?? null,
    };
  });
}

/**
 * Function for converting an array of survey page sections into an array of survey page section db rows.
 * If section contains options and/or subquestions or follow-up sections, they are returned as unmodified.
 * @param surveySections
 * @param pageId
 * @param parentSectionId
 * @returns
 */
function surveySectionsToRows(
  surveySections: SurveyPageSection[],
  pageId: number,
  parentSectionId?: number,
  predecessorSectionId?: number,
) {
  return surveySections.filter(Boolean).map((surveySection, index) => {
    const {
      id,
      type,
      title,
      body = undefined,
      options = undefined,
      subQuestions = undefined,
      followUpSections = undefined,
      categoryGroups = undefined,
      info = undefined,
      groups = undefined,
      fileName = undefined,
      filePath = undefined,
      conditions = undefined,
      ...details
    } = { ...(surveySection as any) }; // TODO fix typing here
    return {
      id,
      survey_page_id: pageId,
      idx: index,
      type: type,
      title: title,
      body: body,
      details,
      options,
      subQuestions,
      followUpSections,
      categoryGroups,
      groups,
      parent_section: parentSectionId ?? null,
      predecessor_section: predecessorSectionId ?? null,
      info: info,
      file_name: fileName,
      file_path: filePath,
      conditions,
    } as DBSurveyPageSection & {
      options: SectionOption[];
      subQuestions: SurveyMapSubQuestion[];
      followUpSections: SurveyFollowUpSection[];
      categoryGroups: SectionOptionCategoryGroup[];
      groups: SectionOptionGroup[];
      conditions: Conditions;
    };
  });
}

/**
 *
 * @param conditions
 * @param sectionId
 * @returns
 */

function conditionsToRows(
  conditions: Conditions,
  sectionId: number,
  pageId: number,
) {
  return [
    ...conditions.equals.map((val) => ({
      section_id: sectionId,
      survey_page_id: pageId,
      equals: val,
      less_than: null,
      greater_than: null,
    })),
    ...conditions.greaterThan.map((val) => ({
      section_id: sectionId,
      survey_page_id: pageId,
      greater_than: val,
      equals: null,
      less_than: null,
    })),
    ...conditions.lessThan.map((val) => ({
      section_id: sectionId,
      survey_page_id: pageId,
      less_than: val,
      equals: null,
      greater_than: null,
    })),
  ];
}

/**
 * Convert section options to db rows
 * @param sectionOptions
 * @param sectionId
 * @param optionGroupId
 * @returns DBSectionOption[]
 */
function optionsToRows(
  sectionOptions: SectionOption[],
  sectionId: number,
  optionGroupId?: number,
): DBSectionOption[] {
  return sectionOptions.map((option, index) => {
    return {
      section_id: sectionId,
      id: option.id ?? null,
      idx: index,
      text: option.text,
      info: option.info,
      group_id: optionGroupId ?? null,
    } as DBSectionOption;
  });
}

/**
 * Publish survey by setting its start date to 'now'.
 * If end date is in the past, reset it to null.
 * @param surveyId
 */
export async function publishSurvey(surveyId: number) {
  const row = await getDb().oneOrNone<DBSurvey>(
    `
    UPDATE data.survey
      SET start_date = NOW(),
      end_date = CASE
        WHEN end_date < NOW() THEN NULL
        ELSE end_date
      END
      WHERE id = $1 RETURNING *;
  `,
    [surveyId],
  );

  if (!row) {
    throw new InternalServerError(
      `Error while publishing survey with id:${surveyId}`,
    );
  }

  return dbSurveyToSurvey(row);
}

/**
 * End survey by setting its end date to 'now'
 * @param surveyId
 */
export async function unpublishSurvey(surveyId: number) {
  const row = await getDb().oneOrNone(
    `
    UPDATE data.survey SET end_date = NOW() WHERE id = $1 RETURNING *;
  `,
    [surveyId],
  );

  if (!row) {
    throw new InternalServerError(
      `Error while publishing survey with id:${surveyId}`,
    );
  }

  return dbSurveyToSurvey(row);
}

/**
 * Store file to database table 'data.files'
 * @param fileBuffer
 * @param filePath
 * @param fileName
 * @param mimeType
 * @param details
 * @returns Database row id of the uploaded image
 */

/**
 * Store file to database table 'data.files'
 * @param param0 File info
 * @returns Path and name of the uploaded file
 */
export async function storeFile({
  buffer,
  path,
  name,
  mimetype,
  details,
  surveyId,
}: {
  buffer: Buffer;
  path: string[];
  name: string;
  mimetype: string;
  details: { [key: string]: any };
  surveyId: number;
}) {
  const isImage = mimetype.startsWith('image/');
  let compressedFileString: string | null = null;
  try {
    if (isImage) {
      compressedFileString = `\\x${(await compressImage(buffer, 20)).toString(
        'hex',
      )}`;
    }
  } catch (error) {
    logger.info(`Error while compressing image: ${error}`);
  }

  const fileString = `\\x${buffer.toString('hex')}`;

  const splittedFileNameArray = name.split('.');
  const extension = splittedFileNameArray.pop();

  const searchFileName = `${splittedFileNameArray.join('.')}%.${extension}`;
  const { count } = await getDb().one<{ count: number }>(
    `SELECT count(id)::int FROM data.files WHERE file_name LIKE $1;`,
    [searchFileName],
  );
  const randomHash = (Math.random() * 10)
    .toString(36)
    .replace(/\./g, '_')
    .substring(0, 6);
  const fileUrl = `${splittedFileNameArray.join('.')}${
    count > 0 ? `-${randomHash}` : ''
  }.${extension}`;

  // Normalize details to NFC to prevent errors when sending details in HTTP headers
  if (details) {
    for (const key in details) {
      if (typeof details[key] === 'string') {
        details[key] = details[key].normalize('NFC');
      }
    }
  }

  const row = await getDb().oneOrNone<{ path: string[]; name: string }>(
    `
    INSERT INTO data.files (file, compressed_file, details, file_path, file_name, mime_type, survey_id)
    VALUES ($(fileString), $(compressedFileString), $(details), $(path), $(fileUrl), $(mimetype), $(surveyId))
    ON CONFLICT ON CONSTRAINT pk_files DO UPDATE SET
      file = $(fileString),
      compressed_file = $(compressedFileString),
      details = $(details),
      file_path = $(path),
      file_name = $(fileUrl),
      mime_type = $(mimetype),
      survey_id = $(surveyId)
    RETURNING file_path AS path, file_name AS name;
    `,
    {
      fileString,
      compressedFileString,
      details,
      path,
      fileUrl,
      mimetype,
      surveyId,
    },
  );

  if (!row) {
    throw new InternalServerError(`Error while inserting file to db`);
  }

  return row;
}

/**
 * Get a single file with id from the database
 * @param fileName
 * @param filePath
 * @returns File
 */
export async function getFile(fileName: string, filePath: string[]) {
  const row = await getDb().oneOrNone<{
    file: Buffer;
    mime_type: string;
    details: { [key: string]: any };
  }>(
    `
    SELECT file, mime_type, details FROM data.files WHERE file_name = $1 AND file_path = $2;
  `,
    [fileName, filePath],
  );

  if (!row) {
    throw new NotFoundError(
      `File with fileName ${fileName} filePath ${filePath} not found`,
    );
  }

  return {
    data: row.file,
    mimeType: row.mime_type,
    details: row.details,
  } as File;
}

/**
 * Get all survey images from the database
 * @returns SurveyImage[]
 */
export async function getImages(imagePath: string[], getCompressed = false) {
  const rows = await getDb().manyOrNone(
    `
    SELECT id, details, ${
      getCompressed ? 'compressed_file AS file' : 'file'
    }, file_name, file_path
    FROM data.files
    WHERE file_path = $1
    ORDER BY id;
  `,
    [imagePath],
  );

  return rows.map((row) => ({
    id: row.id,
    data: row.file?.toString('base64'),
    attributions: row.details?.attributions,
    altText: row.details?.imageAltText,
    fileName: row.file_name,
    filePath: row.file_path,
  })) as ImageFile[];
}

export async function updateDetails(
  fileId: number,
  details: Record<string, unknown>,
) {
  const update = await getDb().oneOrNone<{ id: number }>(
    `UPDATE data.files SET details = $1 WHERE id = $2 RETURNING id;`,
    [details, fileId],
  );

  return update.id === fileId;
}

/**
 * Delete a single file from the db
 * @param fileName name of the file
 * @param filePath path of the file
 * @returns
 */
export async function removeFile(fileName: string, filePath: string[]) {
  return await getDb().none(
    `
    DELETE FROM data.files WHERE file_name = $1 AND file_path = $2;
  `,
    [fileName, filePath],
  );
}

/**
 * Checks if the given user is allowed to edit the survey with the given ID.
 * @param user User
 * @param surveyId Survey ID
 * @param survey Optional partial survey object to avoid DB query
 * @returns Whether the user can edit the survey
 */
export async function userCanEditSurvey(
  user: User,
  surveyId: number,
  survey?: Partial<DBSurvey>,
) {
  const { author_id: authorId, admins } =
    survey ??
    (await getDb().oneOrNone<{
      author_id: string;
      admins: string[];
    }>(`SELECT author_id, admins FROM data.survey WHERE id = $1`, [surveyId]));

  return isAdmin(user) || user.id === authorId || admins.includes(user.id);
}

/**
 * Get all options for a given survey
 * @param surveyId Survey ID
 * @returns Options
 */
export async function getOptionsForSurvey(surveyId: number) {
  const rows = await getDb().manyOrNone<DBSectionOption>(
    `
    SELECT o.* FROM
      data.option o
      INNER JOIN data.page_section ps ON ps.id = o.section_id
      INNER JOIN data.survey_page sp ON sp.id = ps.survey_page_id
    WHERE sp.survey_id = $1
  `,
    [surveyId],
  );

  return rows.map(
    (row): SectionOption => ({
      id: row.id,
      text: row.text,
      info: row.info,
    }),
  );
}

/**
 * Get all distinct email addresses used for report auto sending
 * @returns Distinct email addresses
 */
export async function getDistinctAutoSendToEmails() {
  const rows = await getDb().manyOrNone<{ email: string }>(`
    SELECT DISTINCT UNNEST(email_auto_send_to) AS email FROM data.survey
  `);
  return rows.map((row) => row.email);
}

function areSectionCountLimitsRespected(sections: SurveySectionRow[]): boolean {
  const sectionCounts: Partial<Record<SurveyPageSection['type'], number>> = {};

  for (const section of sections) {
    const type = section.type;
    sectionCounts[type] = (sectionCounts[type] ?? 0) + 1;

    const limit = surveySectionCountLimitations[type];
    if (limit !== undefined && sectionCounts[type] > limit) {
      return false;
    }
  }

  return true;
}
