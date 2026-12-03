import ExcelJS from 'exceljs';

jest.mock('@src/database');
jest.mock('@src/logger');
jest.mock('./map', () => ({}));
jest.mock('./answer', () => ({
  ...jest.requireActual('./answer'),
  getAnswerDBEntries: jest.fn(),
  getSectionHeaders: jest.fn(),
  getPersonalInfosForSurvey: jest.fn(),
}));

import { getExcelFile } from './excelExport';

const answerMocks = jest.requireMock('./answer');

const createdAt = new Date('2026-01-02T10:00:00Z');

const checkboxSection = {
  sectionId: 1,
  sectionIndex: 0,
  pageIndex: 0,
  questionIndex: 0,
  title: { fi: 'Q1' },
  type: 'checkbox',
  details: { allowCustomAnswer: true },
  predecessorSection: null,
  groupIndex: null,
  groupName: null,
};

const sectionHeaders = [
  { ...checkboxSection, optionId: 11, optionIndex: 0, text: { fi: 'A' } },
  { ...checkboxSection, optionId: 12, optionIndex: 1, text: { fi: 'B' } },
  { ...checkboxSection, optionId: 13, optionIndex: 2, text: { fi: 'C' } },
  {
    ...checkboxSection,
    sectionId: 2,
    sectionIndex: 1,
    questionIndex: 1,
    title: { fi: 'Q2' },
    type: 'free-text',
    details: {},
  },
];

const answerEntry = {
  submissionId: 5,
  submissionLanguage: 'fi',
  createdAt,
  groupIndex: null,
};

const answerEntries = [
  { ...answerEntry, sectionId: 1, sectionIndex: 0, valueOptionId: 11 },
  { ...answerEntry, sectionId: 1, sectionIndex: 0, valueOptionId: 12 },
  {
    ...answerEntry,
    sectionId: 1,
    sectionIndex: 0,
    valueOptionId: null,
    valueText: 'Other',
  },
  { ...answerEntry, sectionId: 2, sectionIndex: 1, valueText: 'Free text' },
];

const personalInfoDetails = {
  askName: true,
  askEmail: false,
  askPhone: false,
  askAddress: false,
  customQuestions: [{ ask: true, label: { fi: 'Custom' } }],
};

async function readWorkbook(withPersonalInfo = false) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await getExcelFile(1, withPersonalInfo));
  return workbook;
}

describe('getExcelFile', () => {
  beforeEach(() => {
    answerMocks.getAnswerDBEntries.mockResolvedValue(answerEntries);
    answerMocks.getSectionHeaders.mockResolvedValue(sectionHeaders);
    answerMocks.getPersonalInfosForSurvey.mockResolvedValue([
      {
        submissionId: '5',
        name: 'Matti',
        custom: ['Vastaus'],
        timeStamp: createdAt,
        language: 'fi',
        details: personalInfoDetails,
      },
      {
        submissionId: '6',
        name: 'Maija',
        custom: [null],
        timeStamp: createdAt,
        language: 'en',
        details: personalInfoDetails,
      },
    ]);
  });

  it('returns null when there are no answers', async () => {
    answerMocks.getAnswerDBEntries.mockResolvedValue([]);
    expect(await getExcelFile(1)).toBeNull();
  });

  it('returns null when there are no answers and personal info is requested', async () => {
    answerMocks.getAnswerDBEntries.mockResolvedValue([]);
    answerMocks.getPersonalInfosForSurvey.mockResolvedValue([]);
    expect(await getExcelFile(1, true)).toBeNull();
  });

  it('reads answers and section headers from one read-only snapshot', async () => {
    await getExcelFile(1);

    const [{ mode }] = jest.requireMock('@src/database').getDb().tx
      .mock.lastCall;
    expect(mode.begin()).toBe(
      'begin isolation level repeatable read read only',
    );
    expect(answerMocks.getAnswerDBEntries.mock.lastCall[1]).toBeDefined();
    expect(answerMocks.getSectionHeaders.mock.lastCall[1]).toBe(
      answerMocks.getAnswerDBEntries.mock.lastCall[1],
    );
  });

  it('writes the detailed sheet with one column per option', async () => {
    const ws = (await readWorkbook()).getWorksheet('Vastaukset (laaja)');

    expect(ws.getRow(1).values).toEqual([
      undefined,
      'Vastaustunniste',
      'Aikaleima (UTC)',
      'Vastauskieli',
      's1k1 (Monivalintakysymys): Q1',
      's1k1 (Monivalintakysymys): Q1',
      's1k1 (Monivalintakysymys): Q1',
      's1k1 (Monivalintakysymys): Q1',
      's1k2 (Vapaatekstikysymys): Q2',
    ]);
    expect(ws.getCell('D1').isMerged).toBe(true);
    expect(ws.getCell('G1').master.address).toBe('D1');
    expect(ws.getRow(2).values).toEqual([
      undefined,
      'Vastaustunniste',
      'Aikaleima (UTC)',
      'Vastauskieli',
      'A',
      'B',
      'C',
      'joku muu mikä?',
    ]);
    expect(ws.getRow(3).values).toEqual([
      undefined,
      5,
      createdAt,
      'fi',
      '✓',
      '✓',
      undefined,
      'Other',
      'Free text',
    ]);
  });

  it('writes the compact sheet with options separated by semicolons', async () => {
    const ws = (await readWorkbook()).getWorksheet('Vastaukset (tiivis)');

    expect(ws.getCell('D1').value).toBe('s1k1 (Monivalintakysymys): Q1');
    expect(ws.getCell('D3').value).toBe('A; B; Other');
    expect(ws.getCell('E3').value).toBe('Free text');
  });

  it('includes personal info columns and personal info only submissions', async () => {
    const ws = (await readWorkbook(true)).getWorksheet('Vastaukset (tiivis)');

    expect(ws.getCell('D1').value).toBe('Vastaajan nimi');
    expect(ws.getCell('E1').value).toBe('Custom');
    expect(ws.getRow(3).getCell(4).value).toBe('Matti');
    expect(ws.getRow(3).getCell(5).value).toBe('Vastaus');
    expect(ws.getRow(4).values).toEqual([
      undefined,
      6,
      createdAt,
      'en',
      'Maija',
    ]);
  });

  it('keeps commas and newlines in free-text answers', async () => {
    answerMocks.getAnswerDBEntries.mockResolvedValue([
      {
        ...answerEntry,
        sectionId: 2,
        sectionIndex: 1,
        valueText: 'Hello, world\nsecond line',
      },
    ]);

    const ws = (await readWorkbook()).getWorksheet('Vastaukset (tiivis)');

    expect(ws.getCell('E3').value).toBe('Hello, world\nsecond line');
  });

  it('writes multi-matrix "don\'t know" answers as EOS', async () => {
    answerMocks.getSectionHeaders.mockResolvedValue([
      {
        ...checkboxSection,
        type: 'multi-matrix',
        details: {
          subjects: [{ fi: 'S1' }],
          classes: [{ fi: 'C1' }],
          allowEmptyAnswer: true,
        },
      },
    ]);
    answerMocks.getAnswerDBEntries.mockResolvedValue([
      { ...answerEntry, sectionId: 1, sectionIndex: 0, valueJson: [['-1']] },
    ]);

    const workbook = await readWorkbook();

    const wide = workbook.getWorksheet('Vastaukset (laaja)');
    expect(wide.getRow(2).values).toEqual([
      undefined,
      'Vastaustunniste',
      'Aikaleima (UTC)',
      'Vastauskieli',
      'C1',
      'EOS',
    ]);
    expect(wide.getCell('E3').value).toBe('✓');
    expect(
      workbook.getWorksheet('Vastaukset (tiivis)').getCell('D3').value,
    ).toBe('EOS');
  });

  it('aligns custom answers with asked custom questions only', async () => {
    answerMocks.getPersonalInfosForSurvey.mockResolvedValue([
      {
        submissionId: '5',
        name: 'Matti',
        custom: ['Developer'],
        timeStamp: createdAt,
        language: 'fi',
        details: {
          ...personalInfoDetails,
          customQuestions: [
            { ask: false, label: { fi: 'Syntymävuosi' } },
            { ask: true, label: { fi: 'Ammatti' } },
            { ask: false, label: { fi: '' } },
          ],
        },
      },
    ]);

    const ws = (await readWorkbook(true)).getWorksheet('Vastaukset (tiivis)');

    expect(ws.getCell('E1').value).toBe('Ammatti');
    expect(ws.getCell('F1').value).toBe('s1k1 (Monivalintakysymys): Q1');
    expect(ws.getRow(3).getCell(5).value).toBe('Developer');
  });
});
