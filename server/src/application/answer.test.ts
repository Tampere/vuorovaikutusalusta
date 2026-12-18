process.env.TZ = 'Europe/Helsinki';

jest.mock('@src/database');
jest.mock('@src/logger');
jest.mock('./map', () => ({}));

import {
  answerEntriesToCSV,
  createCSVHeaders,
  getCSVFile,
  getPersonalInfoHeadersForCSV,
} from './answer';

describe('getCSVFile', () => {
  it('returns null when there are no answers and personal info is requested', async () => {
    expect(await getCSVFile(1, true)).toBeNull();
  });
});

describe('answerEntriesToCSV', () => {
  it('writes timestamps in UTC and marks the header', async () => {
    const csv = await answerEntriesToCSV({
      headers: [],
      submissions: [
        {
          submissionId: 5,
          answers: {},
          timeStamp: new Date('2026-01-02T10:00:00Z'),
          submissionLanguage: 'fi',
        },
      ],
    });

    expect(csv.split('\n').slice(0, 2)).toEqual([
      '"Vastaustunniste","Aikaleima (UTC)","Vastauskieli"',
      '5,02-01-2026 10:00,fi',
    ]);
  });
});

describe('createCSVHeaders', () => {
  it('adds an EOS column per subject for multi-matrix with empty answers allowed', () => {
    const headers = createCSVHeaders([
      {
        sectionId: 1,
        sectionIndex: 0,
        pageIndex: 0,
        title: { fi: 'Q1', en: 'Q1' },
        type: 'multi-matrix',
        details: {
          subjects: [{ fi: 'S1', en: 'S1' }],
          classes: [{ fi: 'C1', en: 'C1' }],
          allowEmptyAnswer: true,
        },
        parentSection: null,
        predecessorSection: null,
        groupName: null,
        groupIndex: null,
        optionId: null,
        optionIndex: null,
        text: null,
        questionIndex: 0,
      },
    ]);

    expect(headers.map((header) => Object.keys(header)[0])).toEqual([
      '0-0-1-1',
      '0-0-1--1',
    ]);
  });
});

describe('getPersonalInfoHeadersForCSV', () => {
  it('includes only asked custom questions so headers align with stored answers', () => {
    const headers = getPersonalInfoHeadersForCSV({
      submissionId: '1',
      name: null,
      email: null,
      phone: null,
      address: null,
      custom: ['Developer'],
      timeStamp: new Date('2026-01-02T10:00:00Z'),
      language: 'fi',
      details: {
        isRequired: false,
        askName: false,
        askEmail: false,
        askPhone: false,
        askAddress: false,
        customQuestions: [
          { ask: false, label: { fi: 'Syntymävuosi', en: 'Year of birth' } },
          { ask: true, label: { fi: 'Ammatti', en: 'Occupation' } },
          { ask: false, label: { fi: '', en: '' } },
        ],
      },
    });

    expect(headers).toEqual(['Ammatti']);
  });
});
