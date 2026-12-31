import {
  AnswerEntry,
  GeoBudgetingAnswer,
  LanguageCode,
  PersonalInfoAnswer,
  SectionOption,
  Survey,
  SurveyFollowUpSection,
  SurveyGeoBudgetingQuestion,
  SurveyMapQuestion,
  SurveyMatrixQuestion,
  SurveyPageSection,
  SurveyPersonalInfoQuestion,
} from '@interfaces/survey';
import logger from '@src/logger';
import useTranslations from '@src/translations/useTranslations';
import moment from 'moment';
import PDFDocument from 'pdfkit';
import PdfPrinter from 'pdfmake';
import { Content } from 'pdfmake/interfaces';
import { getDb } from '../database';
import {
  ScreenshotJobData,
  ScreenshotJobReturnData,
  getScreenshots,
} from './screenshot';
import { findTarget, getTargetCounts, getUsedBudget } from './geoBudget';
import { resolveMarkerIcon, resolveMarkerIconValue } from './markerIcon';
import { getFile, getOptionsForSurvey } from './survey';

const fonts = {
  Courier: {
    normal: 'Courier',
    bold: 'Courier-Bold',
    italics: 'Courier-Oblique',
    bolditalics: 'Courier-BoldOblique',
  },
  Helvetica: {
    normal: 'Helvetica',
    bold: 'Helvetica-Bold',
    italics: 'Helvetica-Oblique',
    bolditalics: 'Helvetica-BoldOblique',
  },
  Times: {
    normal: 'Times-Roman',
    bold: 'Times-Bold',
    italics: 'Times-Italic',
    bolditalics: 'Times-BoldItalic',
  },
  Symbol: {
    normal: 'Symbol',
  },
  ZapfDingbats: {
    normal: 'ZapfDingbats',
  },
};

async function getStaticIconSvg(name: string) {
  const data = await getDb().oneOrNone<{
    svg: Buffer;
  }>('SELECT svg FROM application.static_icons WHERE name=$(name)', {
    name,
  });
  return data?.svg?.toString();
}

/**
 * Converts a PDFDocument to a Buffer
 * @param pdf The PDFDocument to convert
 * @returns The Buffer containing the PDF
 */
async function convertPdfToBuffer(pdf: typeof PDFDocument) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    pdf.on('data', (chunk) => {
      chunks.push(chunk);
    });
    pdf.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    pdf.on('error', reject);
    pdf.end();
  });
}

function findFollowUpSection(
  sections: SurveyPageSection[],
  entryId: number,
): SurveyPageSection | null {
  for (const section of sections) {
    const followUpSection = section.followUpSections?.find(
      (followUpSection) => followUpSection.id === entryId,
    );
    if (followUpSection) {
      return followUpSection;
    }
  }
  return null;
}

function prepareMapAnswers(
  survey: Survey,
  answerEntries: AnswerEntry[],
): ScreenshotJobData {
  return answerEntries
    .filter((entry): entry is AnswerEntry<'map' | 'geo-budgeting'> =>
      ['map', 'geo-budgeting'].includes(entry.type),
    )
    .reduce(
      (jobData, entry) => {
        const page = survey.pages.find((page) =>
          page.sections.some(
            (section) =>
              section.id === entry.sectionId ||
              section.followUpSections?.some(
                (followUpSection) => followUpSection.id === entry.sectionId,
              ),
          ),
        );
        // Entry type matches the section type
        const question = (page.sections.find(
          (section) => section.id === entry.sectionId,
        ) ?? findFollowUpSection(page.sections, entry.sectionId)) as
          | SurveyMapQuestion
          | SurveyGeoBudgetingQuestion;
        if (!question) {
          return jobData;
        }
        return {
          ...jobData,
          answers: [
            ...jobData.answers,
            ...entry.value.map((answer, index) => ({
              sectionId: entry.sectionId,
              index,
              feature: answer.geometry,
              visibleLayerIds: answer.mapLayers ?? page.sidebar.mapLayers,
              question,
              // Geo-budgeting answers are shown with the icon of the placed target
              markerIcon:
                question.type === 'geo-budgeting'
                  ? resolveMarkerIconValue(
                      findTarget(
                        question,
                        (answer as GeoBudgetingAnswer).targetKey,
                      )?.icon,
                    )
                  : resolveMarkerIcon(question),
            })),
          ],
        };
      },
      {
        mapUrl: survey.mapUrl,
        answers: [],
      } as ScreenshotJobData,
    );
}

function getPersonalInfoForPrint(
  personalInfoQuestion: SurveyPersonalInfoQuestion,
  answer: PersonalInfoAnswer,
  lang: LanguageCode,
) {
  const tr = useTranslations(lang);

  if (!personalInfoQuestion || !answer) {
    return [];
  }

  const data: Content[] = [
    ...(personalInfoQuestion.askName
      ? [{ text: `${tr.PersonalInfo.name}: ${answer.name ?? ''}` }]
      : []),
    ...(personalInfoQuestion.askEmail
      ? [{ text: `${tr.PersonalInfo.email}: ${answer.email ?? ''}` }]
      : []),
    ...(personalInfoQuestion.askPhone
      ? [{ text: `${tr.PersonalInfo.phone}: ${answer.phone ?? ''}` }]
      : []),
    ...(personalInfoQuestion.askAddress
      ? [{ text: `${tr.PersonalInfo.address}: ${answer.address ?? ''}` }]
      : []),
    ...personalInfoQuestion.customQuestions
      .filter((q) => q.ask)
      .map((q, idx) => {
        return { text: `${q.label?.[lang]}: ${answer.custom[idx] ?? ''}` };
      })
      .filter((t) => !t.text.endsWith(': ')), //Filter out empty answers
  ].map((e) => {
    return { ...e, fontSize: 12, margin: [0, 0, 0, 8] };
  });

  const personalInfoContent: Content[] = [
    {
      text: `${tr.PersonalInfo.label}:`,
      fontSize: 12,
      bold: true,
      margin: [0, 10, 0, 8],
    },
    ...data,
  ];

  return personalInfoContent;
}

async function getFrontPage(
  survey: Survey,
  submissionId: number,
  timestamp: Date,
  answerEntries: AnswerEntry[],
  language: LanguageCode,
): Promise<Content> {
  const tr = useTranslations(language);
  const image = survey.backgroundImageName
    ? await getFile(survey.backgroundImageName, survey.backgroundImagePath)
    : null;

  const personalInfoAnswerEntry = answerEntries.find(
    (entry) => entry.type === 'personal-info',
  );

  // Only print the personal info if it was given as an answer to a question in this survey
  const personalInfoQuestion = survey.pages
    .flatMap((page) =>
      page.sections.flatMap((section) => [
        section,
        ...(section.followUpSections ?? []),
      ]),
    )
    .find(
      (section): section is SurveyPersonalInfoQuestion =>
        section.type === 'personal-info' &&
        section.id === personalInfoAnswerEntry?.sectionId,
    );

  const personalInfo = getPersonalInfoForPrint(
    personalInfoQuestion,
    personalInfoAnswerEntry?.value,
    language,
  );

  const [logo, banner] = await Promise.all([
    getStaticIconSvg('logo'),
    getStaticIconSvg('banner'),
  ]);

  const attachmentFileNames = answerEntries
    .filter(
      (entry): entry is AnswerEntry & { type: 'attachment' } =>
        entry.type === 'attachment',
    )
    .map((entry) => entry.value[0]?.fileName)
    .filter(Boolean);
  return [
    logo && {
      svg: logo,
      width: 200,
      absolutePosition: { x: 360, y: 20 },
    },
    banner && {
      svg: banner,
      width: 100,
      absolutePosition: { x: 40, y: 780 },
    },
    {
      text: '',
      margin: [0, image ? 120 : 300, 0, 0],
    },
    image && {
      image: `data:image/png;base64,${image.data.toString('base64')}`,
      width: 498.9,
      margin: [0, 0, 0, 10],
    },
    {
      headlineLevel: 1,
      text: survey.title?.[language]?.toLocaleUpperCase(),
      fontSize: 15,
      bold: true,
      margin: [0, 0, 0, 10],
    },
    {
      headlineLevel: 2,
      text: survey.subtitle?.[language],
      fontSize: 12,
      bold: true,
      margin: [0, 0, 0, 10],
    },
    // Add the remaining "info fields" from one array as they have identical styling
    [
      ...(survey.email?.info ?? []).map(
        (item) => `${item.name?.[language]}: ${item.value?.[language]}`,
      ),
      `${tr.submissionId}: ${submissionId}`,
      `${tr.responseTime}: ${moment(timestamp).format('DD.MM.YYYY HH:mm')}`,
      attachmentFileNames.length > 0 &&
        `${tr.attachments}: ${attachmentFileNames.join(', ')}`,
    ]
      .filter(Boolean)
      .map((text) => ({
        text,
        fontSize: 12,
        margin: [0, 0, 0, 10],
      })),
    personalInfo,
    { text: '', pageBreak: 'after' },
  ];
}

function getOptionSelectionText(
  value: string | number,
  options: SectionOption[],
  language: LanguageCode,
) {
  const tr = useTranslations(language);

  if (typeof value === 'string') {
    return `${tr.somethingElse}: ${value}`;
  }
  const option = options.find((option) => option.id === value);
  return option?.text[language] ?? '-';
}

function getContent(
  answerEntry: AnswerEntry,
  sections: SurveyPageSection[],
  screenshots: ScreenshotJobReturnData[],
  options: SectionOption[],
  isSubQuestion = false,
  isFollowUpSection = false,
  language: LanguageCode,
): Content[] {
  if (!answerEntry) {
    return [];
  }
  const tr = useTranslations(language);
  const sectionIndex = sections.findIndex(
    (section) => answerEntry.sectionId === section.id,
  );
  const section = sections[sectionIndex];

  const heading: Content = {
    text: section.title?.[language],
    style: isSubQuestion
      ? 'subQuestionTitle'
      : isFollowUpSection
        ? 'followUpSectionTitle'
        : 'questionTitle',
  };

  const style = isSubQuestion
    ? 'subQuestionAnswer'
    : isFollowUpSection
      ? 'followUpSectionAnswer'
      : 'answer';

  switch (answerEntry.type) {
    case 'free-text':
      return [
        heading,
        {
          text: answerEntry.value,
          style,
        },
      ];
    case 'radio': {
      return [
        heading,
        {
          text: getOptionSelectionText(answerEntry.value, options, language),
          style,
        },
      ];
    }
    case 'checkbox':
    case 'grouped-checkbox':
    case 'categorized-checkbox': {
      return [
        heading,
        ...answerEntry.value.map((value) => ({
          text: getOptionSelectionText(value, options, language),
          style,
        })),
      ];
    }
    case 'numeric':
    case 'slider': {
      return [
        heading,
        {
          text: answerEntry.value == null ? '-' : String(answerEntry.value),
          style,
        },
      ];
    }
    case 'matrix': {
      const question = section as SurveyMatrixQuestion;
      return [
        heading,
        {
          ul: question.subjects.map((subject, index) => ({
            text: `${subject?.[language]}: ${
              answerEntry.value[index] === '-1'
                ? tr.dontKnow
                : answerEntry.value[index] == null
                  ? '-'
                  : (question.classes[Number(answerEntry.value[index])]?.[
                      language
                    ] ?? '-')
            }`,
            style,
          })),
        },
      ];
    }
    case 'multi-matrix': {
      const question = section as SurveyMatrixQuestion;

      return [
        heading,
        {
          ul: question.subjects.map((subject, index) => ({
            text: `${subject?.[language]}: ${
              answerEntry.value[index].length > 0
                ? answerEntry.value[index]
                    .map((classIndex: string) =>
                      classIndex === '-1'
                        ? tr.dontKnow
                        : question.classes[Number(classIndex)]?.[language],
                    )
                    .join(', ')
                : '-'
            }`,
            style,
          })),
        },
      ];
    }
    case 'sorting': {
      return [
        heading,
        !answerEntry.value
          ? {
              text: '-',
              style,
            }
          : {
              ol: answerEntry.value.map((value) => ({
                text: `${getOptionSelectionText(value, options, language)}`,
                style,
              })),
            },
      ];
    }
    case 'map': {
      if (!answerEntry.value.length) {
        return [heading, { text: '-', style }];
      }
      return [
        heading,
        ...answerEntry.value.map((answer, index) => {
          const screenshot = screenshots.find(
            (screenshot) =>
              screenshot.sectionId === answerEntry.sectionId &&
              screenshot.index === index,
          );
          return {
            columns: [
              {
                image:
                  'data:image/png;base64,' +
                  screenshot.image.toString('base64'),
                width: 200,
                style,
              },
              [
                { text: 'Merkintä:', style: 'subQuestionTitle' },
                {
                  text: `${index + 1}/${answerEntry.value.length}`,
                  style: 'subQuestionAnswer',
                },
                { text: 'Näkyvät tasot:', style: 'subQuestionTitle' },
                {
                  text: !screenshot.layerNames.length
                    ? '-'
                    : screenshot.layerNames.join(', '),
                  style: 'subQuestionAnswer',
                },
                ...answer.subQuestionAnswers.map((subQuestionAnswer) => {
                  const mapQuestion = section as SurveyMapQuestion;
                  return getContent(
                    subQuestionAnswer,
                    mapQuestion.subQuestions,
                    [],
                    options,
                    true,
                    false,
                    language,
                  );
                }),
              ],
            ],
          };
        }),
      ];
    }
    case 'geo-budgeting': {
      const question = section as SurveyGeoBudgetingQuestion;
      const numberFormat = new Intl.NumberFormat(language, {
        maximumFractionDigits: 2,
      });
      const formatAmount = (amount: number) =>
        `${numberFormat.format(amount)} ${question.unit ?? ''}`.trim();
      const counts = getTargetCounts(answerEntry.value);
      const removedCount = answerEntry.value.filter(
        (answer) => !findTarget(question, answer.targetKey),
      ).length;
      if (!answerEntry.value.length) {
        return [heading, { text: '-', style }];
      }
      return [
        heading,
        {
          ul: [
            ...(question.targets ?? [])
              .filter((target) => counts[target.key])
              .map((target) => ({
                text: `${target.name?.[language] ?? ''}: ${
                  counts[target.key]
                } × ${formatAmount(target.price ?? 0)} = ${formatAmount(
                  counts[target.key] * (target.price ?? 0),
                )}`,
                style,
              })),
            ...(removedCount
              ? [
                  {
                    text: `${tr.GeoBudgeting.removedTarget}: ${removedCount} ${tr.GeoBudgeting.pieces}`,
                    style,
                  },
                ]
              : []),
          ],
        },
        {
          text: `${tr.GeoBudgeting.total}: ${formatAmount(
            getUsedBudget(question, answerEntry.value),
          )} / ${formatAmount(question.totalBudget ?? 0)}`,
          style,
        },
        ...answerEntry.value.map((answer, index) => {
          const screenshot = screenshots.find(
            (screenshot) =>
              screenshot.sectionId === answerEntry.sectionId &&
              screenshot.index === index,
          );
          const target = findTarget(question, answer.targetKey);
          return {
            columns: [
              (screenshot
                ? {
                    image:
                      'data:image/png;base64,' +
                      screenshot.image.toString('base64'),
                    width: 200,
                    style,
                  }
                : { text: '', width: 200 }) as Content,
              [
                {
                  text: `${tr.GeoBudgeting.target}:`,
                  style: 'subQuestionTitle',
                },
                {
                  text: `${
                    target?.name?.[language] ?? tr.GeoBudgeting.removedTarget
                  } (${index + 1}/${answerEntry.value.length})`,
                  style: 'subQuestionAnswer',
                },
                {
                  text: `${tr.GeoBudgeting.price}:`,
                  style: 'subQuestionTitle',
                },
                {
                  text: target ? formatAmount(target.price ?? 0) : '-',
                  style: 'subQuestionAnswer',
                },
                {
                  text: `${tr.GeoBudgeting.visibleLayers}:`,
                  style: 'subQuestionTitle',
                },
                {
                  text: !screenshot?.layerNames.length
                    ? '-'
                    : screenshot.layerNames.join(', '),
                  style: 'subQuestionAnswer',
                },
              ],
            ],
          };
        }),
      ];
    }
    // Unlisted types are ignored in the PDF
    default:
      return [];
  }
}

/**
 * Generates a PDF for a single submission.
 * @param survey Survey
 * @param submission Info about the newly created submission
 * @param answerEntries Answer entries for the submission
 * @returns
 */
export async function generatePdf(
  survey: Survey,
  submission: { id: number; timestamp: Date },
  answerEntries: AnswerEntry[],
  language: LanguageCode,
) {
  const start = Date.now();
  const options = await getOptionsForSurvey(survey.id);

  const sections = survey.pages.reduce(
    (sections, page) => [...sections, ...page.sections],
    [] as SurveyPageSection[],
  );

  const followUpSections = sections.reduce(
    (followUps, section) => [
      ...followUps,
      ...(section?.followUpSections ?? []),
    ],
    [] as SurveyFollowUpSection[],
  );

  const screenshotJobData = prepareMapAnswers(survey, answerEntries);
  const screenshots = await getScreenshots(screenshotJobData);

  logger.debug(
    `Fetched ${screenshots.length} screenshots in ${Date.now() - start}ms`,
  );
  const content: Content = [
    await getFrontPage(
      survey,
      submission.id,
      submission.timestamp,
      answerEntries,
      language,
    ),
    ...sections.map((section) => [
      ...getContent(
        answerEntries.find((entry) => entry.sectionId === section.id),
        sections,
        screenshots,
        options,
        false,
        false,
        language,
      ),
      ...(section?.followUpSections?.map((section) =>
        getContent(
          answerEntries.find((entry) => entry.sectionId === section.id),
          followUpSections,
          screenshots,
          options,
          false,
          true,
          language,
        ),
      ) ?? []),
    ]),
  ];

  const document = new PdfPrinter(fonts).createPdfKitDocument({
    content,
    defaultStyle: {
      font: 'Helvetica',
    },
    styles: {
      questionTitle: {
        fontSize: 18,
        bold: true,
        margin: [0, 0, 0, 10],
      },
      answer: {
        fontSize: 12,
        margin: [0, 0, 0, 20],
      },
      subQuestionTitle: {
        fontSize: 12,
        bold: true,
        margin: [5, 0, 0, 5],
      },
      subQuestionAnswer: {
        margin: [5, 0, 0, 5],
        fontSize: 12,
      },
      followUpSectionTitle: {
        fontSize: 15,
        color: '#696969',
        bold: true,
        margin: [0, 0, 0, 10],
      },
      followUpSectionAnswer: {
        margin: [0, 0, 0, 15],
        fontSize: 12,
      },
    },
  });
  return convertPdfToBuffer(document);
}
