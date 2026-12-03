jest.mock('@src/database');
jest.mock('@src/logger');
jest.mock('./map', () => ({}));

import { getPersonalInfoHeadersForCSV } from './answer';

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
