import { AnswerEntry } from '@interfaces/survey';
import {
  createMockPersonalInfoQuestion,
  createMockSurvey,
} from '@tests/data/survey';
import { EventEmitter } from 'events';

const mockCreatePdf = jest.fn();

jest.mock('@src/database');
jest.mock('@src/logger');
jest.mock('./screenshot', () => ({
  getScreenshots: jest.fn().mockResolvedValue([]),
}));
jest.mock('./survey', () => ({
  getFile: jest.fn(),
  getOptionsForSurvey: jest.fn().mockResolvedValue([]),
}));
jest.mock('pdfmake', () =>
  jest.fn(() => ({ createPdfKitDocument: mockCreatePdf })),
);

import { generatePdf } from './pdf-generator';

function personalInfoEntry(sectionId: number) {
  return {
    type: 'personal-info',
    sectionId,
    value: {
      name: 'Testi Vastaaja',
      email: 'vastaaja@example.com',
      phone: '',
      address: '',
      custom: [],
    },
  } as AnswerEntry;
}

/** Generates the PDF and returns its content definition as a string */
async function getPdfContent(answerEntries: AnswerEntry[]) {
  const survey = createMockSurvey(1, 1);
  survey.pages[0].sections = [createMockPersonalInfoQuestion(10)];
  await generatePdf(
    survey,
    { id: 5, timestamp: new Date() },
    answerEntries,
    'fi',
  );
  return JSON.stringify(mockCreatePdf.mock.calls[0][0].content);
}

describe('generatePdf', () => {
  beforeEach(() => {
    mockCreatePdf.mockReset();
    mockCreatePdf.mockImplementation(() => {
      const document = new EventEmitter();
      return Object.assign(document, { end: () => document.emit('end') });
    });
  });

  it('prints the personal info given to a question of the survey', async () => {
    const content = await getPdfContent([personalInfoEntry(10)]);
    expect(content).toContain('Testi Vastaaja');
    expect(content).toContain('vastaaja@example.com');
  });

  it('does not print personal info given to a question of another survey', async () => {
    const content = await getPdfContent([personalInfoEntry(99)]);
    expect(content).not.toContain('Testi Vastaaja');
    expect(content).not.toContain('vastaaja@example.com');
  });
});
