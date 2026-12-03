import { LocalizedText } from '@interfaces/survey';
import useTranslations, {
  getTranslation,
} from '@src/translations/useTranslations';
import { getDb, snapshotTxMode } from '@src/database';
import ExcelJS from 'exceljs';
import {
  SectionHeader,
  SubmissionPersonalInfo,
  createCSVSubmissions,
  getAnswerDBEntries,
  getHeaderKey,
  getPersonalInfosForSurvey,
  getSectionDetailsForHeader,
  getSectionHeaders,
} from './answer';

const tr = useTranslations('fi');

const CHECKMARK = '✓';
const OPTION_SEPARATOR = '; ';
const DATE_FORMAT = 'dd.mm.yyyy hh:mm';
const HEADER_ROW_HEIGHTS = [28, 22];
const ROW_HEIGHT = { min: 20, max: 80, line: 15 };
const MAX_COLUMN_WIDTH = 50;

const GREY_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFEEEEEE' },
};
const BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' },
  left: { style: 'thin' },
  bottom: { style: 'thin' },
  right: { style: 'thin' },
};
const HEADER_ALIGNMENT: Partial<ExcelJS.Alignment> = {
  vertical: 'middle',
  indent: 1,
};
const DATA_ALIGNMENT: Partial<ExcelJS.Alignment> = {
  vertical: 'middle',
  horizontal: 'center',
  wrapText: true,
};
const TEXT_ALIGNMENT: Partial<ExcelJS.Alignment> = {
  ...DATA_ALIGNMENT,
  horizontal: 'left',
};

type Answers = Record<string, string | number>;
type CellValue = string | number | Date | null;

interface ExportRow {
  submissionId: number;
  timeStamp: Date;
  language: string;
  answers: Answers;
  personalInfo?: SubmissionPersonalInfo;
}

interface MetaColumn {
  header: string;
  getValue: (row: ExportRow) => CellValue;
}

interface AnswerColumn {
  groupKey: string;
  groupLabel: string;
  optionLabel: string;
  isText: boolean;
  getValue: (answers: Answers) => string | number | null;
}

const fi = (text?: LocalizedText) => text?.['fi'] ?? '';

function valueOf(key: string, isBinary = false) {
  return (answers: Answers) => {
    const value = answers[key];
    if (value == null || value === '') return null;
    return isBinary && value === 1 ? CHECKMARK : value;
  };
}

function joinSelected(
  options: { key: string; text: string }[],
  customKey?: string,
) {
  return (answers: Answers) => {
    const selected = options
      .filter((option) => answers[option.key] === 1)
      .map((option) => option.text);
    const custom = customKey && answers[customKey];
    const values = custom ? [...selected, String(custom)] : selected;
    return values.length > 0 ? values.join(OPTION_SEPARATOR) : null;
  };
}

function getSectionContexts(sectionMetadata: SectionHeader[]) {
  const predecessorIndexes = sectionMetadata.reduce<Record<number, string>>(
    (acc, section) =>
      section.predecessorSection
        ? acc
        : {
            ...acc,
            [section.sectionId]: `${section.pageIndex}-${section.sectionIndex}`,
          },
    {},
  );

  const sectionGroups = sectionMetadata.reduce<Record<string, SectionHeader[]>>(
    (groups, section) => {
      const groupKey = section.predecessorSection
        ? `${predecessorIndexes[section.predecessorSection]}-f${section.sectionIndex}`
        : `${section.pageIndex}-${section.sectionIndex}`;
      (groups[groupKey] ??= []).push(section);
      return groups;
    },
    {},
  );

  return Object.entries(sectionGroups)
    .filter(([, sections]) => sections[0].type !== 'personal-info')
    .map(([groupKey, sections]) => {
      const head = sections[0];
      const typeInfix = [
        head.predecessorSection ? tr.followUpLabel : null,
        getTranslation(tr.questionTypes, head.type),
      ]
        .filter(Boolean)
        .join(' / ');
      return {
        head,
        sections,
        groupKey,
        groupLabel: `${getSectionDetailsForHeader(head, predecessorIndexes)}${
          typeInfix ? ` (${typeInfix})` : ''
        }: ${fi(head.title)}`,
        key: (groupIndex?: number, optionIndex?: number) =>
          getHeaderKey(
            head.pageIndex,
            head.sectionIndex,
            groupIndex,
            optionIndex,
            head.predecessorSection,
            predecessorIndexes,
          ),
      };
    });
}

type SectionContext = ReturnType<typeof getSectionContexts>[number];

function multiMatrixOptions({ head }: SectionContext) {
  return [
    ...(head.details.classes ?? []).map((className, classIndex) => ({
      label: fi(className),
      optionIndex: classIndex + 1,
    })),
    ...(head.details.allowEmptyAnswer
      ? [{ label: 'EOS', optionIndex: -1 }]
      : []),
  ];
}

function customAnswerKey({ head, key }: SectionContext) {
  return head.details.allowCustomAnswer ? key(undefined, -1) : undefined;
}

function wideColumns(context: SectionContext): AnswerColumn[] {
  const { head, sections, groupKey, groupLabel, key } = context;
  const column = { groupKey, groupLabel, optionLabel: '', isText: false };

  switch (head.type) {
    case 'radio':
    case 'checkbox':
    case 'grouped-checkbox':
    case 'categorized-checkbox': {
      const customKey = customAnswerKey(context);
      return [
        ...sections.map((section) => ({
          ...column,
          groupKey: section.groupIndex
            ? `${groupKey}-${section.groupIndex}`
            : groupKey,
          groupLabel: section.groupName
            ? `${groupLabel} - ${fi(section.groupName)}`
            : groupLabel,
          optionLabel: fi(section.text),
          getValue: valueOf(key(section.groupIndex, section.optionId), true),
        })),
        ...(customKey
          ? [
              {
                ...column,
                optionLabel: tr.customAnswerLabel,
                getValue: valueOf(customKey),
              },
            ]
          : []),
      ];
    }
    case 'matrix':
      return (head.details.subjects ?? []).map((subject, subjectIndex) => ({
        ...column,
        optionLabel: fi(subject),
        getValue: valueOf(key(subjectIndex + 1)),
      }));
    case 'multi-matrix':
      return (head.details.subjects ?? []).flatMap((subject, subjectIndex) =>
        multiMatrixOptions(context).map(({ label, optionIndex }) => ({
          ...column,
          groupKey: `${groupKey}-${subjectIndex + 1}`,
          groupLabel: `${groupLabel} - ${fi(subject)}`,
          optionLabel: label,
          getValue: valueOf(key(subjectIndex + 1, optionIndex), true),
        })),
      );
    case 'sorting':
      return sections.map((section) => ({
        ...column,
        optionLabel: `${section.optionIndex + 1}.`,
        getValue: valueOf(key(undefined, section.optionIndex + 1)),
      }));
    default:
      return [
        {
          ...column,
          isText: head.type === 'free-text',
          getValue: valueOf(key()),
        },
      ];
  }
}

function compactColumns(context: SectionContext): AnswerColumn[] {
  const { head, sections, groupKey, groupLabel, key } = context;
  const column = { groupKey, groupLabel, optionLabel: '', isText: false };
  const toOption = (section: SectionHeader) => ({
    key: key(section.groupIndex, section.optionId),
    text: fi(section.text),
  });

  switch (head.type) {
    case 'radio':
    case 'checkbox':
      return [
        {
          ...column,
          getValue: joinSelected(
            sections.map(toOption),
            customAnswerKey(context),
          ),
        },
      ];
    case 'grouped-checkbox':
    case 'categorized-checkbox':
      return Object.values(
        sections.reduce<Record<number, SectionHeader[]>>((groups, section) => {
          (groups[section.groupIndex ?? 0] ??= []).push(section);
          return groups;
        }, {}),
      ).map((groupSections) => ({
        ...column,
        optionLabel: fi(groupSections[0].groupName),
        getValue: joinSelected(groupSections.map(toOption)),
      }));
    case 'multi-matrix':
      return (head.details.subjects ?? []).map((subject, subjectIndex) => ({
        ...column,
        optionLabel: fi(subject),
        getValue: joinSelected(
          multiMatrixOptions(context).map(({ label, optionIndex }) => ({
            key: key(subjectIndex + 1, optionIndex),
            text: label,
          })),
        ),
      }));
    case 'sorting':
      return [
        {
          ...column,
          getValue: (answers) => {
            const values = sections
              .map((_, index) => answers[key(undefined, index + 1)])
              .map((value, index) => (value ? `${index + 1}. ${value}` : null))
              .filter(Boolean);
            return values.length > 0 ? values.join(OPTION_SEPARATOR) : null;
          },
        },
      ];
    default:
      return wideColumns(context);
  }
}

function buildMetaColumns(personalInfo?: SubmissionPersonalInfo): MetaColumn[] {
  const details = personalInfo?.details;
  const personalInfoColumns = details
    ? [
        {
          asked: details.askName,
          header: tr.PersonalInfo.exportName,
          getValue: (row: ExportRow) => row.personalInfo?.name ?? null,
        },
        {
          asked: details.askEmail,
          header: tr.PersonalInfo.exportEmail,
          getValue: (row: ExportRow) => row.personalInfo?.email ?? null,
        },
        {
          asked: details.askPhone,
          header: tr.PersonalInfo.exportPhone,
          getValue: (row: ExportRow) => row.personalInfo?.phone ?? null,
        },
        {
          asked: details.askAddress,
          header: tr.PersonalInfo.exportAddress,
          getValue: (row: ExportRow) => row.personalInfo?.address ?? null,
        },
        ...details.customQuestions
          .filter((question) => question.ask)
          .map((question, index) => ({
            asked: true,
            header: fi(question.label),
            getValue: (row: ExportRow) =>
              row.personalInfo?.custom?.[index] ?? null,
          })),
      ]
    : [];

  return [
    { header: tr.submissionId, getValue: (row) => row.submissionId },
    { header: tr.timestamp, getValue: (row) => row.timeStamp },
    { header: tr.responseLanguage, getValue: (row) => row.language },
    ...personalInfoColumns.filter((column) => column.asked),
  ];
}

function buildRows(
  submissions: ReturnType<typeof createCSVSubmissions>,
  personalInfoRows: SubmissionPersonalInfo[] | null,
) {
  const personalInfoById = new Map(
    (personalInfoRows ?? []).map((personalInfo) => [
      Number(personalInfo.submissionId),
      personalInfo,
    ]),
  );
  const rows = submissions.map((submission) => ({
    submissionId: submission.submissionId,
    timeStamp: submission.timeStamp,
    language: submission.submissionLanguage,
    answers: submission.answers,
    personalInfo: personalInfoById.get(submission.submissionId),
  }));
  const submissionIds = new Set(rows.map((row) => row.submissionId));

  const personalInfoOnlyRows = (personalInfoRows ?? [])
    .filter(
      (personalInfo) => !submissionIds.has(Number(personalInfo.submissionId)),
    )
    .map((personalInfo) => ({
      submissionId: Number(personalInfo.submissionId),
      timeStamp: personalInfo.timeStamp,
      language: personalInfo.language,
      answers: {},
      personalInfo,
    }));

  return [...rows, ...personalInfoOnlyRows];
}

function writeWorksheet(
  ws: ExcelJS.Worksheet,
  metaColumns: MetaColumn[],
  answerColumns: AnswerColumn[],
  rows: ExportRow[],
) {
  const isTextColumn = [
    ...metaColumns.map(() => false),
    ...answerColumns.map((column) => column.isText),
  ];
  const values = rows.map((row) => [
    ...metaColumns.map((column) => column.getValue(row)),
    ...answerColumns.map((column) => column.getValue(row.answers)),
  ]);
  const cellLength = (value: CellValue) =>
    value instanceof Date ? DATE_FORMAT.length : String(value ?? '').length;

  const widths = [
    ...metaColumns.map((column) => column.header.length),
    ...answerColumns.map((column) => {
      const groupSize = answerColumns.filter(
        (other) => other.groupKey === column.groupKey,
      ).length;
      return Math.max(
        column.optionLabel.length,
        Math.ceil(column.groupLabel.length / groupSize),
      );
    }),
  ].map((headerWidth, columnIndex) =>
    Math.max(
      headerWidth,
      ...values.map((rowValues) =>
        Math.min(MAX_COLUMN_WIDTH, cellLength(rowValues[columnIndex])),
      ),
    ),
  );
  ws.columns = widths.map((width) => ({ width }));

  const [groupHeaderRow, optionHeaderRow] = HEADER_ROW_HEIGHTS.map(
    (height, index) => {
      const row = ws.getRow(index + 1);
      row.height = height;
      return row;
    },
  );

  metaColumns.forEach((column, index) => {
    const cell = groupHeaderRow.getCell(index + 1);
    cell.value = column.header;
    cell.font = { bold: true };
    cell.alignment = HEADER_ALIGNMENT;
    cell.border = BORDER;
    ws.mergeCells(1, index + 1, HEADER_ROW_HEIGHTS.length, index + 1);
  });

  let groupStart = metaColumns.length + 1;
  answerColumns.forEach((column, index) => {
    const columnNumber = metaColumns.length + index + 1;

    const groupCell = groupHeaderRow.getCell(columnNumber);
    groupCell.value = column.groupLabel;
    groupCell.font = { bold: true };
    groupCell.alignment = HEADER_ALIGNMENT;
    groupCell.border = BORDER;

    const optionCell = optionHeaderRow.getCell(columnNumber);
    optionCell.value = column.optionLabel || null;
    optionCell.alignment = DATA_ALIGNMENT;
    optionCell.border = BORDER;
    if (!column.optionLabel) optionCell.fill = GREY_FILL;

    if (answerColumns[index + 1]?.groupKey === column.groupKey) return;
    if (columnNumber > groupStart) {
      ws.mergeCells(1, groupStart, 1, columnNumber);
    }
    groupStart = columnNumber + 1;
  });

  values.forEach((rowValues, rowIndex) => {
    const row = ws.getRow(HEADER_ROW_HEIGHTS.length + rowIndex + 1);
    let maxLines = 1;
    rowValues.forEach((value, columnIndex) => {
      const cell = row.getCell(columnIndex + 1);
      cell.value = value;
      cell.alignment = isTextColumn[columnIndex]
        ? TEXT_ALIGNMENT
        : DATA_ALIGNMENT;
      cell.border = BORDER;
      if (value instanceof Date) cell.numFmt = DATE_FORMAT;
      maxLines = Math.max(
        maxLines,
        Math.ceil(cellLength(value) / widths[columnIndex]),
      );
    });
    row.height = Math.min(
      ROW_HEIGHT.max,
      Math.max(ROW_HEIGHT.min, maxLines * ROW_HEIGHT.line),
    );
  });
}

/**
 * Handler function for downloading answers as an Excel workbook with a detailed
 * and a compact worksheet
 * @param surveyId
 * @param withPersonalInfo
 * @returns Promise resolving to xlsx file buffer
 */
export async function getExcelFile(surveyId: number, withPersonalInfo = false) {
  // Read everything from one snapshot so answers and section metadata stay consistent
  const { answerEntries, personalInfoRows, sectionMetadata } = await getDb().tx(
    { mode: snapshotTxMode },
    async (tx) => ({
      answerEntries: await getAnswerDBEntries(surveyId, tx),
      personalInfoRows: withPersonalInfo
        ? await getPersonalInfosForSurvey(surveyId, tx)
        : null,
      sectionMetadata: await getSectionHeaders(surveyId, tx),
    }),
  );
  if (!answerEntries.length && !personalInfoRows?.length) return null;

  const rows = buildRows(
    createCSVSubmissions(answerEntries, sectionMetadata),
    personalInfoRows,
  );
  const metaColumns = buildMetaColumns(personalInfoRows?.[0]);
  const contexts = getSectionContexts(sectionMetadata);

  const workbook = new ExcelJS.Workbook();
  writeWorksheet(
    workbook.addWorksheet(tr.sheetName),
    metaColumns,
    contexts.flatMap(wideColumns),
    rows,
  );
  writeWorksheet(
    workbook.addWorksheet(tr.compactSheetName),
    metaColumns,
    contexts.flatMap(compactColumns),
    rows,
  );
  return workbook.xlsx.writeBuffer();
}
